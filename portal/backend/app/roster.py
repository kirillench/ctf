"""Изменение состава, общее для кабинета и панели организатора."""
import secrets
from collections import defaultdict

from sqlalchemy import delete, select, func
from sqlalchemy.orm import Session

from app.models import Membership, Team


def team_size(db: Session, participant_id: int) -> int:
    seat = db.get(Membership, participant_id)
    if seat is None:
        return 0
    return db.scalar(select(func.count()).select_from(Membership)
                     .where(Membership.team_id == seat.team_id)) or 0


def remove_members(db: Session, pids: list[int], *, rotate=False):
    team_ids = select(Membership.team_id).where(Membership.participant_id.in_(pids))
    teams = db.scalars(select(Team).where(Team.id.in_(team_ids)).order_by(Team.id).with_for_update()).all()
    if not teams:
        return
    # Сначала освобождаем все места, включая место капитана.
    db.execute(delete(Membership).where(Membership.participant_id.in_(pids)))
    remaining = defaultdict(list)
    for seat in db.scalars(select(Membership).where(Membership.team_id.in_([t.id for t in teams]))
                           .order_by(Membership.joined_at, Membership.participant_id)):
        remaining[seat.team_id].append(seat)
    for team in teams:
        members = remaining[team.id]
        if not members:
            db.delete(team)
            continue
        promote = not any(m.slot == 1 for m in members)
        if promote:
            members[0].slot = 1
        if rotate or promote:
            team.invite = secrets.token_urlsafe(24)
