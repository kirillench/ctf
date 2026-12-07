from app.config import settings
from app.models import utcnow


def phase() -> str:
    """before — ещё не началось, running — идёт, after — завершено."""
    now = utcnow()
    if settings.competition_start and now < settings.competition_start:
        return "before"
    if settings.competition_end and now >= settings.competition_end:
        return "after"
    return "running"


def profile_locked() -> bool:
    """После старта участник не может менять профиль сам."""
    return settings.competition_start is not None and utcnow() >= settings.competition_start


def info() -> dict:
    return {
        "phase": phase(),
        "start": settings.competition_start.isoformat() if settings.competition_start else None,
        "end": settings.competition_end.isoformat() if settings.competition_end else None,
        "profile_locked": profile_locked(),
        "server_time": utcnow().isoformat(),
    }
