from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.config import settings
from app.models import EventSchedule, utcnow

# Даты CyberQuest 2027 совпадают, но закрытие регистрации и старт задач независимы.
REGISTRATION_END = "2027-02-13T00:00:00+03:00"
ANNOUNCED_TASK_START = "2027-02-13T00:00:00+03:00"


def utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value.replace(tzinfo=value.tzinfo or timezone.utc).astimezone(timezone.utc)


def info(db: Session, *, lock_schedule: bool = False) -> dict:
    schedule = (db.get(EventSchedule, 1, with_for_update={"read": True}, populate_existing=True)
                if lock_schedule else db.get(EventSchedule, 1))
    start = utc(schedule.start if schedule else settings.competition_start)
    end = utc(schedule.end if schedule else settings.competition_end)
    now = utcnow()
    state = "before" if start and now < start else "after" if end and now >= end else "running"
    visible = schedule.tasks_visible if schedule else True
    task_start = start.isoformat() if start else None
    if not start and not end and not visible:
        # Плановая дата только для таймера. Она не включает задания и не блокирует команды.
        task_start = ANNOUNCED_TASK_START
    return {
        "phase": state,
        "start": start.isoformat() if start else None,
        "end": end.isoformat() if end else None,
        "profile_locked": start is not None and now >= start,
        "teams_locked": (start is not None and now >= start) or (end is not None and now >= end),
        "tasks_visible": visible,
        "task_start": task_start,
        "registration_end": REGISTRATION_END,
        "server_time": now.isoformat(),
        "version": schedule.version if schedule else 0,
    }


def phase(db: Session) -> str:
    return info(db)["phase"]


def profile_locked(db: Session) -> bool:
    return info(db)["profile_locked"]
