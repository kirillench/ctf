from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import Account, AccountStatus, Consent, Participant, PasswordResetRequest, utcnow
from app.security import (
    api_error,
    client_ip,
    create_session,
    destroy_session,
    hash_password,
    rate_limit,
    verify_password,
)
from app.validation import FieldError, check_password, normalize_email, normalize_phone

router = APIRouter(prefix="/api/auth", tags=["auth"])


def validation_error(errors: list[FieldError]):
    return api_error(
        422,
        "validation",
        "Проверьте поля формы",
        errors=[{"field": e.field, "code": e.code, "message": e.message} for e in errors],
    )


class RegisterIn(BaseModel):
    email: str = ""
    password: str = ""
    password_confirm: str = ""
    accept_rules: bool = False


@router.post("/register", status_code=201)
def register(data: RegisterIn, request: Request, response: Response, db: Session = Depends(get_db)):
    rate_limit(f"register:{client_ip(request)}", limit=settings.register_ip_limit, window_seconds=3600)

    errors: list[FieldError] = []
    email = None
    try:
        email = normalize_email(data.email)
    except FieldError as e:
        errors.append(e)
    try:
        check_password(data.password, email)
    except FieldError as e:
        errors.append(e)
    if data.password != data.password_confirm:
        errors.append(FieldError("password_confirm", "mismatch", "Пароли не совпадают"))
    if not data.accept_rules:
        errors.append(FieldError("accept_rules", "required", "Нужно принять правила"))
    if email and db.scalar(select(Account.id).where(Account.email == email)):
        errors.append(FieldError("email", "already_used", "Эта почта уже зарегистрирована"))
    if errors:
        raise validation_error(errors)

    account = Account(email=email, password_hash=hash_password(data.password))
    db.add(account)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        if db.scalar(select(Account.id).where(Account.email == email)):
            raise validation_error([FieldError("email", "already_used", "Эта почта уже зарегистрирована")])
        raise
    db.add(Participant(account_id=account.id))
    db.add(
        Consent(
            account_id=account.id,
            document="rules",
            version=settings.rules_version,
            ip=client_ip(request),
            user_agent=(request.headers.get("user-agent") or "")[:300],
        )
    )
    db.commit()
    create_session(db, account, request, response)
    return {"success": True}


class LoginIn(BaseModel):
    login: str = ""
    password: str = ""


@router.post("/login")
def login(data: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    ip = client_ip(request)
    login_value = data.login.strip().lower()
    rate_limit(f"login:{ip}", limit=settings.login_ip_limit, window_seconds=900)

    account = None
    if "@" in login_value:
        account = db.scalar(select(Account).where(Account.email == login_value))
    else:
        try:
            phone = normalize_phone(login_value)
            account = db.scalar(
                select(Account).join(Participant).where(Participant.phone == phone)
            )
        except FieldError:
            account = None

    failure_key = f"login_failed:{account.id if account else login_value}"
    rate_limit(failure_key, limit=5, window_seconds=900, increment=False)
    if not verify_password(account.password_hash if account else None, data.password):
        rate_limit(failure_key, limit=5, window_seconds=900)
        raise api_error(401, "bad_credentials", "Неверный логин или пароль")

    if account.status == AccountStatus.blocked:
        raise api_error(403, "blocked", "Аккаунт заблокирован. Обратитесь к организаторам.")

    if account.must_change_password and account.temp_password_expires_at:
        if account.temp_password_expires_at < utcnow():
            raise api_error(
                401, "temp_password_expired",
                "Временный пароль истёк, обратитесь к организаторам",
            )

    create_session(db, account, request, response)
    return {"success": True, "must_change_password": account.must_change_password}


@router.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    destroy_session(db, request, response)
    return {"success": True}


class ResetRequestIn(BaseModel):
    contact: str = ""  # email или телефон
    last_name: str = ""
    first_name: str = ""


@router.post("/password/request")
def password_reset_request(data: ResetRequestIn, request: Request, db: Session = Depends(get_db)):
    """Заявка «Забыли пароль». Обрабатывает организатор, звоня на телефон из профиля."""
    ip = client_ip(request)
    rate_limit(f"pwreq:{ip}", limit=3, window_seconds=3600)

    contact = data.contact.strip()[:254]
    full_name = f"{data.last_name.strip()} {data.first_name.strip()}".strip()[:160]
    if not contact or not full_name:
        raise validation_error([FieldError("contact", "required", "Укажите почту или телефон и ФИО")])

    account = None
    if "@" in contact:
        account = db.scalar(select(Account).where(func.lower(Account.email) == contact.lower()))
    else:
        try:
            phone = normalize_phone(contact)
            account = db.scalar(select(Account).join(Participant).where(Participant.phone == phone))
        except FieldError:
            pass

    db.add(
        PasswordResetRequest(
            account_id=account.id if account else None,
            contact=contact,
            full_name=full_name,
            ip=ip,
        )
    )
    db.commit()
    # Ответ одинаковый, чтобы по форме нельзя было узнать, кто зарегистрирован
    return {
        "success": True,
        "message": "Заявка принята. Организатор свяжется с вами по телефону, указанному в профиле.",
    }
