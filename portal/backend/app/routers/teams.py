import re
import secrets
import unicodedata

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import competition, scoring
from app.db import get_db
from app.models import Account, Membership, Participant, PointRules, ProfileStatus, Role, Team
from app.security import api_error, audit, current_account, require_organizer

router = APIRouter(prefix="/api/team", tags=["teams"])


class Create(BaseModel):
    name: str = Field(max_length=100)


class Invite(BaseModel):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{32}$")


def participant(account: Account, db: Session, *, writing=False):
    if account.role != Role.participant:
        raise api_error(403, "participant", "Команды доступны только участникам")
    if writing:
        db.execute(select(Account.id).where(Account.id == account.id).with_for_update())
    p = account.participant
    if not p or p.profile_status != ProfileStatus.ready:
        raise api_error(403, "profile", "Сначала заполните профиль и получите допуск")
    if writing and competition.phase(db) == "after":
        raise api_error(409, "finished", "Соревнование завершено")
    return p


def describe(db, team, pid):
    rows = db.execute(select(Membership.slot, Participant.nickname, Participant.id)
                      .join(Participant, Participant.id == Membership.participant_id)
                      .where(Membership.team_id == team.id).order_by(Membership.slot)).all()
    captain = any(slot == 1 and member == pid for slot, _, member in rows)
    return {"name": team.name, "captain": captain, "invite": team.invite if captain else None,
            "members": [{"nickname": name, "captain": slot == 1, "me": member == pid}
                        for slot, name, member in rows]}


@router.get("")
def mine(response: Response, account: Account = Depends(current_account), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    p = participant(account, db)
    seat = db.get(Membership, p.id)
    return describe(db, db.get(Team, seat.team_id), p.id) if seat else None


def commit(db):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise api_error(409, "team_conflict", "Название уже занято или состав команды изменился")


def free_agent(account, db):
    p = participant(account, db, writing=True)
    if db.get(Membership, p.id):
        raise api_error(409, "member", "Вы уже состоите в команде")
    return p


@router.post("")
def create(data: Create, request: Request, account: Account = Depends(current_account),
           db: Session = Depends(get_db)):
    p = free_agent(account, db)
    name = " ".join(unicodedata.normalize("NFKC", data.name).split())
    if not re.fullmatch(r"[\w .+\-]{2,40}", name) or not any(c.isalnum() for c in name):
        raise api_error(422, "name", "От 2 до 40 символов. Используйте буквы, цифры, пробел, точку, +, - или _")
    team = Team(name=name, name_key=name.casefold(), invite=secrets.token_urlsafe(24))
    db.add(team)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise api_error(409, "name", "Название команды уже занято")
    db.add(Membership(participant_id=p.id, team_id=team.id, slot=1))
    audit(db, account, "team.create", account.id, request, details=f"team={team.id}")
    commit(db)
    return describe(db, team, p.id)


def from_invite(data, db, lock=False):
    stmt = select(Team).where(Team.invite == data.token)
    team = db.scalar(stmt.with_for_update() if lock else stmt)
    if not team:
        raise api_error(404, "invite", "Ссылка недействительна. Запросите новую у капитана.")
    return team


@router.post("/preview")
def preview(data: Invite, account: Account = Depends(current_account), db: Session = Depends(get_db)):
    participant(account, db)
    team = from_invite(data, db)
    return {"name": team.name, "size": len(describe(db, team, None)["members"])}


@router.post("/join")
def join(data: Invite, request: Request, account: Account = Depends(current_account),
         db: Session = Depends(get_db)):
    p = free_agent(account, db)
    team = from_invite(data, db, lock=True)
    rules = db.get(PointRules, 1, with_for_update={"read": True})
    if rules and not rules.mixed and db.scalar(
        select(Participant.id).join(Membership).where(
            Membership.team_id == team.id, Participant.edu_type != p.edu_type).limit(1)
    ):
        raise api_error(409, "group", "Организаторы запретили смешанные команды школ и колледжей")
    slots = set(db.scalars(select(Membership.slot).where(Membership.team_id == team.id)))
    free = sorted(set(range(2, 6)) - slots)
    if not free:
        raise api_error(409, "full", "В команде уже пять участников")
    db.add(Membership(participant_id=p.id, team_id=team.id, slot=free[0]))
    audit(db, account, "team.join", account.id, request, details=f"team={team.id}")
    commit(db)
    return describe(db, team, p.id)


class RulesIn(BaseModel):
    mixed: bool
    multiplier: int = Field(ge=1, le=50)
    first: int = Field(ge=0, le=100)
    second: int = Field(ge=0, le=100)
    third: int = Field(ge=0, le=100)


@router.get("/rules")
def read_rules(org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    row = db.get(PointRules, 1)
    mixed = db.scalars(select(Team.name).join(Membership).join(Participant)
                       .group_by(Team.id, Team.name)
                       .having(func.count(func.distinct(Participant.edu_type)) > 1)).all()
    return {**scoring.rules(db), "mixed": row.mixed if row else True, "existing": mixed,
            "locked": bool(scoring.ledger()["solves"])}


@router.put("/rules")
def save_rules(data: RulesIn, request: Request, org: Account = Depends(require_organizer),
               db: Session = Depends(get_db)):
    if not data.first >= data.second >= data.third:
        raise api_error(422, "rates", "Бонусы должны идти по убыванию")
    row = db.get(PointRules, 1, with_for_update=True)
    if not row:
        row = PointRules(id=1)
        db.add(row)
    elif any(getattr(row, k) != v for k, v in data.model_dump(exclude={"mixed"}).items()):
        if scoring.ledger()["solves"]:
            raise api_error(409, "locked", "После первого решения стоимость и бонусы менять нельзя")
    for k, v in data.model_dump().items():
        setattr(row, k, v)
    audit(db, org, "team.rules", None, request, details=data.model_dump_json())
    commit(db)
    return read_rules(org, db)


@router.post("/rotate")
def rotate(request: Request, account: Account = Depends(current_account), db: Session = Depends(get_db)):
    p = participant(account, db, writing=True)
    seat = db.get(Membership, p.id)
    if not seat or seat.slot != 1:
        raise api_error(403, "captain", "Только капитан может изменить ссылку")
    team = db.get(Team, seat.team_id, with_for_update=True)
    team.invite = secrets.token_urlsafe(24)
    audit(db, account, "team.rotate", account.id, request, details=f"team={team.id}")
    commit(db)
    return describe(db, team, p.id)
