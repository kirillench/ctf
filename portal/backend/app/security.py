import hashlib
import secrets
import string
from datetime import datetime, timedelta, timezone

import redis
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import Account, AccountStatus, AuditLog, Role, UserSession, utcnow

_hasher = PasswordHasher()
_redis = redis.Redis.from_url(settings.redis_url, decode_responses=True)

# Хеш-заглушка: проверяем пароль даже для несуществующего email,
# чтобы время ответа не выдавало, зарегистрирован ли адрес.
_DUMMY_HASH = _hasher.hash("dummy-password-for-timing")


def api_error(status: int, code: str, message: str, **extra) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message, **extra})


# ---------- пароли ----------

def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerifyMismatchError, InvalidHashError):
        return False


def generate_temp_password(length: int = 12) -> str:
    # Без похожих символов (0/O, 1/l/I), чтобы продиктовать по телефону
    alphabet = "".join(c for c in string.ascii_letters + string.digits if c not in "0O1lI")
    return "".join(secrets.choice(alphabet) for _ in range(length))


# ---------- сессии ----------

def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def client_ip(request: Request) -> str:
    return request.client.host if request.client else ""


def create_session(db: Session, account: Account, request: Request, response: Response) -> None:
    token = secrets.token_urlsafe(32)
    db.add(
        UserSession(
            account_id=account.id,
            token_hash=_token_hash(token),
            expires_at=utcnow() + timedelta(days=settings.session_days),
            ip=client_ip(request),
            user_agent=(request.headers.get("user-agent") or "")[:300],
        )
    )
    db.commit()
    response.set_cookie(
        settings.cookie_name,
        token,
        max_age=settings.session_days * 86400,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def destroy_session(db: Session, request: Request, response: Response) -> None:
    token = request.cookies.get(settings.cookie_name)
    if token:
        db.execute(delete(UserSession).where(UserSession.token_hash == _token_hash(token)))
        db.commit()
    response.delete_cookie(settings.cookie_name, path="/")


def destroy_all_sessions(db: Session, account_id: int) -> None:
    db.execute(delete(UserSession).where(UserSession.account_id == account_id))


def _account_from_cookie(request: Request, db: Session) -> Account | None:
    token = request.cookies.get(settings.cookie_name)
    if not token:
        return None
    sess = db.scalar(select(UserSession).where(UserSession.token_hash == _token_hash(token)))
    now = utcnow()
    if sess is None or sess.expires_at < now:
        return None
    if (now - sess.last_seen_at) > timedelta(minutes=5):
        sess.last_seen_at = now
        db.commit()
    return db.get(Account, sess.account_id)


# Пути, доступные с временным паролем: только узнать себя, сменить пароль и выйти
_ALLOWED_WITH_TEMP_PASSWORD = {"/api/me", "/api/me/password", "/api/auth/logout"}


def current_account(request: Request, db: Session = Depends(get_db)) -> Account:
    account = _account_from_cookie(request, db)
    if account is None:
        raise api_error(401, "not_authenticated", "Войдите в систему")
    if account.status == AccountStatus.blocked:
        raise api_error(403, "blocked", "Аккаунт заблокирован", reason=account.blocked_reason)
    if account.must_change_password and request.url.path not in _ALLOWED_WITH_TEMP_PASSWORD:
        raise api_error(403, "must_change_password", "Смените временный пароль")
    return account


def require_organizer(account: Account = Depends(current_account)) -> Account:
    if account.role not in (Role.organizer, Role.admin):
        raise api_error(403, "forbidden", "Недостаточно прав")
    return account


# ---------- лимиты запросов ----------

def rate_limit(key: str, limit: int, window_seconds: int, *, increment: bool = True) -> None:
    """Фиксированное окно в Redis. Бросает 429, если лимит исчерпан."""
    bucket = f"rl:{key}:{int(datetime.now(timezone.utc).timestamp()) // window_seconds}"
    if increment:
        count = _redis.eval(
            "local n = redis.call('INCR', KEYS[1]); "
            "if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end; return n",
            1, bucket, window_seconds,
        )
        exhausted = count > limit
    else:
        exhausted = int(_redis.get(bucket) or 0) >= limit
    if exhausted:
        raise api_error(429, "rate_limited", "Слишком много попыток, подождите немного")


# ---------- журнал ----------

def audit(db: Session, actor: Account | None, action: str, target_id: int | None,
          request: Request | None = None, details: str | None = None) -> None:
    db.add(
        AuditLog(
            actor_id=actor.id if actor else None,
            action=action,
            target_account_id=target_id,
            details=details,
            ip=client_ip(request) if request else None,
        )
    )
