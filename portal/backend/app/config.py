from datetime import datetime

from pydantic import field_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://portal:portal@localhost/portal"
    redis_url: str = "redis://localhost:6379/1"
    ctfd_url: str = "http://localhost:8001"
    bridge_key: str = ""

    cookie_name: str = "portal_session"
    cookie_secure: bool = False
    session_days: int = 14
    register_ip_limit: int = 300
    login_ip_limit: int = 600

    competition_start: datetime | None = None
    competition_end: datetime | None = None
    profile_moderation: bool = False

    # Версии документов, на которые участник даёт согласие
    rules_version: str = "2026-1"
    pd_consent_version: str = "2026-1"

    bootstrap_admin_email: str | None = None
    bootstrap_admin_password: str | None = None

    @field_validator(
        "competition_start", "competition_end", "bootstrap_admin_email",
        "bootstrap_admin_password", mode="before",
    )
    @classmethod
    def empty_to_none(cls, v):
        return None if v == "" else v


settings = Settings()
