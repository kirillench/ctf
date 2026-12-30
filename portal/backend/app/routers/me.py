from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import competition, ctfd, server_status, roster
from app.directory import institutions
from app.config import settings
from app.db import get_db
from app.models import (
    Account,
    AccountStatus,
    Consent,
    CtfdStatus,
    EduType,
    Membership,
    Participant,
    ProfileStatus,
    Role,
    utcnow,
)
from app.routers.auth import validation_error
from app.security import (
    api_error,
    client_ip,
    create_session,
    current_account,
    destroy_all_sessions,
    hash_password,
    verify_password,
    audit,
)
from app.validation import (
    FieldError,
    check_grade,
    check_password,
    format_phone,
    normalize_institution,
    normalize_name_part,
    normalize_nickname,
    normalize_phone,
    normalize_place,
)

router = APIRouter(prefix="/api", tags=["me"], lifespan=server_status.monitor)

PROFILE_FIELDS = [
    ("last_name", "Фамилия"),
    ("first_name", "Имя"),
    ("nickname", "Никнейм"),
    ("phone", "Телефон"),
    ("edu_type", "Где учитесь"),
    ("region", "Регион"),
    ("city", "Населённый пункт"),
    ("institution", "Учебное заведение"),
    ("grade", "Класс или курс"),
]


def has_pd_consent(db: Session, account_id: int) -> bool:
    return bool(
        db.scalar(
            select(Consent.id).where(
                Consent.account_id == account_id,
                Consent.document == "personal_data",
                Consent.version == settings.pd_consent_version,
            )
        )
    )


def profile_view(db: Session, account: Account) -> dict:
    p = account.participant
    size = roster.team_size(db, p.id) if p else 0
    missing = [label for key, label in PROFILE_FIELDS if p is None or getattr(p, key) in (None, "")]
    consent = has_pd_consent(db, account.id)
    if not consent:
        missing.append("Согласие на обработку персональных данных")
    total = len(PROFILE_FIELDS) + 1
    return {
        "email": account.email,
        "role": account.role,
        "must_change_password": account.must_change_password,
        "profile": None if p is None else {
            "last_name": p.last_name,
            "first_name": p.first_name,
            "middle_name": p.middle_name,
            "nickname": p.nickname,
            "phone": p.phone,
            "phone_display": format_phone(p.phone),
            "edu_type": p.edu_type,
            "region": p.region,
            "city": p.city,
            "institution": p.institution,
            "grade": p.grade,
            "pd_consent": consent,
        },
        "profile_status": p.profile_status if p else None,
        "team_size": size,
        "task_access_ready": bool(p and p.profile_status == ProfileStatus.ready and 1 <= size <= 5),
        "profile_missing": missing,
        "profile_progress": round(100 * (total - len(missing)) / total),
        "ctfd_ready": bool(p and p.ctfd and p.ctfd.status == CtfdStatus.created),
        "competition": competition.info(db),
    }


@router.get("/me")
def me(account: Account = Depends(current_account), db: Session = Depends(get_db)):
    return profile_view(db, account)


@router.post("/me/presence", status_code=204)
def presence(account: Account = Depends(current_account)):
    if account.role == Role.participant and not server_status.mark_present(account.id):
        raise api_error(503, "presence_unavailable", "Не удалось обновить статус")


class ProfileIn(BaseModel):
    institution_from_catalog: bool = False
    last_name: str = ""
    first_name: str = ""
    middle_name: str = ""
    nickname: str = ""
    phone: str = ""
    edu_type: str = ""
    region: str = ""
    city: str = ""
    institution: str = ""
    grade: int | str | None = None
    accept_pd: bool = False


@router.put("/me/profile")
def update_profile(
    data: ProfileIn,
    request: Request,
    account: Account = Depends(current_account),
    db: Session = Depends(get_db),
):
    return save_profile(data, request, account, db)


def save_profile(data: ProfileIn, request: Request, account: Account, db: Session,
                 editor: Account | None = None):
    staff_edit = editor is not None
    account = db.get(Account, account.id, with_for_update=True, populate_existing=True)
    if not account or account.status == AccountStatus.deleting:
        raise api_error(409, "deleting", "Профиль больше недоступен")
    p = account.participant
    if p is None:
        raise api_error(403, "not_participant", "Профиль есть только у участников")
    if not staff_edit and p.profile_status != ProfileStatus.incomplete and competition.profile_locked(db):
        raise api_error(
            403, "profile_locked",
            "Соревнование началось — изменить профиль может только организатор",
        )

    errors: list[FieldError] = []
    values: dict = {}

    def run(field, fn):
        try:
            values[field] = fn()
        except FieldError as e:
            errors.append(e)

    run("last_name", lambda: normalize_name_part(data.last_name, "last_name"))
    run("first_name", lambda: normalize_name_part(data.first_name, "first_name"))
    run("middle_name", lambda: normalize_name_part(data.middle_name, "middle_name", required=False))
    run("nickname", lambda: normalize_nickname(data.nickname))
    run("phone", lambda: normalize_phone(data.phone))
    run("region", lambda: normalize_place(data.region, "region"))
    run("city", lambda: normalize_place(data.city, "city"))
    if data.institution in institutions(data.region, data.city, data.edu_type):
        values["institution"] = data.institution
    elif data.institution_from_catalog:
        errors.append(FieldError("institution", "mismatch", "Выберите заведение в указанном населённом пункте"))
    else:
        run("institution", lambda: normalize_institution(data.institution))

    if data.edu_type not in (EduType.school, EduType.college):
        errors.append(FieldError("edu_type", "required", "Выберите: школа или колледж"))
    else:
        values["edu_type"] = data.edu_type
        run("grade", lambda: check_grade(data.edu_type, data.grade))

    consent_given = has_pd_consent(db, account.id)
    if staff_edit and not consent_given:
        raise api_error(409, "consent_required", "Участник должен сначала принять согласие в своём кабинете")
    if not consent_given and not data.accept_pd:
        errors.append(
            FieldError("accept_pd", "required", "Нужно согласие на обработку персональных данных")
        )

    if "phone" in values and db.scalar(
        select(Participant.id).where(Participant.phone == values["phone"], Participant.id != p.id)
    ):
        errors.append(FieldError("phone", "already_used", "Этот номер уже указан у другого участника"))
    if "nickname" in values and db.scalar(
        select(Participant.id).where(
            func.lower(Participant.nickname) == values["nickname"].lower(), Participant.id != p.id
        )
    ):
        errors.append(FieldError("nickname", "already_used", "Никнейм занят"))

    if errors:
        raise validation_error(errors)

    if values["edu_type"] != p.edu_type and db.get(Membership, p.id):
        raise api_error(409, "team_group", "Нельзя менять учебную группу после вступления в команду")
    changed = any(getattr(p, key) != value for key, value in values.items())
    for key, value in values.items():
        setattr(p, key, value)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        conflicts = []
        if db.scalar(select(Participant.id).where(Participant.phone == values["phone"], Participant.id != p.id)):
            conflicts.append(FieldError("phone", "already_used", "Этот номер уже указан у другого участника"))
        if db.scalar(select(Participant.id).where(func.lower(Participant.nickname) == values["nickname"].lower(), Participant.id != p.id)):
            conflicts.append(FieldError("nickname", "already_used", "Никнейм занят"))
        if conflicts:
            raise validation_error(conflicts)
        raise

    if not consent_given:
        db.add(
            Consent(
                account_id=account.id,
                document="personal_data",
                version=settings.pd_consent_version,
                ip=client_ip(request),
                user_agent=(request.headers.get("user-agent") or "")[:300],
            )
        )

    if p.profile_status == ProfileStatus.incomplete or (changed and settings.profile_moderation and not staff_edit):
        p.profile_status = (
            ProfileStatus.review if settings.profile_moderation else ProfileStatus.ready
        )
        p.profile_completed_at = utcnow()
    link = p.ctfd
    if changed and link:
        link.status = CtfdStatus.pending
    if staff_edit:
        # Организатор не может принять согласие от лица участника.
        audit(db, editor, "profile.update", account.id, request)
    db.commit()

    # Готовим игровой аккаунт заранее; при сбое повторим при открытии заданий
    if p.profile_status == ProfileStatus.ready:
        try:
            ctfd.ensure_ctfd_user(db, p)
        except HTTPException:
            pass

    db.refresh(account)
    return profile_view(db, account)


class PasswordChangeIn(BaseModel):
    current_password: str = ""
    new_password: str = ""
    new_password_confirm: str = ""


@router.post("/me/password")
def change_password(
    data: PasswordChangeIn,
    request: Request,
    response: Response,
    account: Account = Depends(current_account),
    db: Session = Depends(get_db),
):
    if not verify_password(account.password_hash, data.current_password):
        raise validation_error([FieldError("current_password", "wrong", "Неверный текущий пароль")])
    errors = []
    try:
        check_password(data.new_password, account.email, field="new_password")
    except FieldError as e:
        errors.append(e)
    if data.new_password != data.new_password_confirm:
        errors.append(FieldError("new_password_confirm", "mismatch", "Пароли не совпадают"))
    if data.new_password == data.current_password:
        errors.append(FieldError("new_password", "same", "Новый пароль совпадает с текущим"))
    if errors:
        raise validation_error(errors)

    account.password_hash = hash_password(data.new_password)
    account.must_change_password = False
    account.temp_password_expires_at = None
    # Выходим со всех устройств и открываем новую сессию на текущем
    destroy_all_sessions(db, account.id)
    db.commit()
    create_session(db, account, request, response)
    return {"success": True}
