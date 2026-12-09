from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.exc import IntegrityError
from fastapi import HTTPException

from app.config import settings

engine = create_engine(settings.database_url, pool_pre_ping=True)
SessionLocal = sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Iterator[Session]:
    with SessionLocal() as db:
        try:
            yield db
        except IntegrityError as exc:
            db.rollback()
            constraint = getattr(getattr(exc.orig, "diag", None), "constraint_name", "")
            fields = {
                "accounts_email_key": ("email", "Эта почта уже зарегистрирована"),
                "participants_phone_key": ("phone", "Этот номер уже указан у другого участника"),
                "participants_nickname_key": ("nickname", "Никнейм занят"),
                "ix_participants_nickname_lower": ("nickname", "Никнейм занят"),
            }
            if constraint not in fields:
                raise
            field, message = fields[constraint]
            raise HTTPException(422, detail={
                "code": "validation", "message": "Проверьте поля формы",
                "errors": [{"field": field, "code": "already_used", "message": message}],
            }) from exc
