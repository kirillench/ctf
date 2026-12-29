from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.config import settings
from app.models import EventSchedule, utcnow


def utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value.replace(tzinfo=value.tzinfo or timezone.utc).astimezone(timezone.utc)


def info(db: Session) -> dict:
    schedule = db.get(EventSchedule, 1)
    start = utc(schedule.start if schedule else settings.competition_start)
    end = utc(schedule.end if schedule else settings.competition_end)
    now = utcnow()
    state = "before" if start and now < start else "after" if end and now >= end else "running"
    return {
        "phase": state,
        "start": start.isoformat() if start else None,
        "end": end.isoformat() if end else None,
        "profile_locked": start is not None and now >= start,
        "server_time": now.isoformat(),
        "version": schedule.version if schedule else 0,
    }


def phase(db: Session) -> str:
    return info(db)["phase"]


def profile_locked(db: Session) -> bool:
    return info(db)["profile_locked"]
