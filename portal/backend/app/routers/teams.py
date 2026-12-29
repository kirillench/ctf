import re
import secrets
import unicodedata

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import competition, roster, scoring
from app.db import get_db
from app.models import Account, AccountStatus, Membership, Participant, PointRules, ProfileStatus, Role, Team
from app.security import api_error, audit, current_account, require_organizer

router = APIRouter(prefix="/api/team", tags=["teams"])


class Create(BaseModel):
    name: str = Field(max_length=100)


class Invite(BaseModel):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{32}$")


class Leave(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    team_id: int = Field(gt=0, le=2147483647)


class Kick(Leave):
    participant_id: int = Field(gt=0, le=2147483647)


def check_open(db, *, lock=False):
    if competition.info(db, lock_schedule=lock)["teams_locked"]:
        raise api_error(409, "teams_locked", "Составы команд зафиксированы. Изменения закрыты.")


def participant(account: Account, db: Session, *, writing=False):
    if account.role != Role.participant:
        raise api_error(403, "participant", "Команды доступны только участникам")
    if writing:
        status = db.scalar(select(Account.status).where(Account.id == account.id).with_for_update())
        if status != AccountStatus.active:
            raise api_error(403, "inactive", "Аккаунт недоступен")
    p = account.participant
    if not p or p.profile_status != ProfileStatus.ready:
        raise api_error(403, "profile", "Сначала заполните профиль и получите допуск")
    if writing:
        check_open(db)
    return p


def describe(db, team, pid):
    rows = db.execute(select(Membership.slot, Participant.nickname, Participant.id)
                      .join(Participant, Participant.id == Membership.participant_id)
                      .where(Membership.team_id == team.id).order_by(Membership.slot)).all()
    captain = any(slot == 1 and member == pid for slot, _, member in rows)
    return {"id": team.id, "name": team.name, "captain": captain,
            "invite": team.invite if captain and not competition.info(db)["teams_locked"] else None,
            "members": [{"participant_id": member, "nickname": name, "captain": slot == 1, "me": member == pid}
                        for slot, name, member in rows]}


@router.get("")
def mine(response: Response, account: Account = Depends(current_account), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    p = participant(account, db)
    team = db.scalar(select(Team).join(Membership).where(Membership.participant_id == p.id)
                     .with_for_update(read=True, of=Team))
    if team and db.scalar(select(Membership.team_id).where(Membership.participant_id == p.id)) == team.id:
        return describe(db, team, p.id)
    return None


def commit(db, *, roster_change=True):
    try:
        # После ожидания блокировки команды время старта уже могло наступить.
        if roster_change:
            check_open(db, lock=True)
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
    check_open(db)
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


def locked_team(db, team_id, pid):
    team = db.scalar(select(Team).join(Membership).where(
        Team.id == team_id, Membership.participant_id == pid).with_for_update(of=Team))
    seat = db.get(Membership, pid, populate_existing=True)
    if not team or not seat or seat.team_id != team.id:
        raise api_error(409, "team_changed", "Состав изменился. Обновите команду.")
    return team, seat


@router.post("/leave")
def leave(data: Leave, request: Request, account: Account = Depends(current_account),
          db: Session = Depends(get_db)):
    p = participant(account, db, writing=True)
    team, _ = locked_team(db, data.team_id, p.id)
    roster.remove_members(db, [p.id])
    audit(db, account, "team.leave", account.id, request, details=f"team={team.id}")
    commit(db)
    return None


@router.post("/kick")
def kick(data: Kick, request: Request, account: Account = Depends(current_account),
         db: Session = Depends(get_db)):
    p = participant(account, db, writing=True)
    team, seat = locked_team(db, data.team_id, p.id)
    if seat.slot != 1:
        raise api_error(403, "captain", "Исключать участников может только капитан")
    if data.participant_id == p.id:
        raise api_error(409, "self", "Чтобы выйти из команды, нажмите «Выйти из команды»")
    target = db.get(Membership, data.participant_id)
    if not target or target.team_id != team.id:
        raise api_error(409, "team_changed", "Этого участника нет в вашей команде")
    roster.remove_members(db, [data.participant_id], rotate=True)
    audit(db, account, "team.kick", None, request,
          details=f"team={team.id}, participant={data.participant_id}")
    db.flush()
    result = describe(db, team, p.id)
    commit(db)
    return result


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
    commit(db, roster_change=False)
    return read_rules(org, db)


@router.post("/rotate")
def rotate(request: Request, account: Account = Depends(current_account), db: Session = Depends(get_db)):
    p = participant(account, db, writing=True)
    team_id = db.scalar(select(Membership.team_id).where(Membership.participant_id == p.id))
    team, seat = locked_team(db, team_id, p.id)
    if seat.slot != 1:
        raise api_error(403, "captain", "Только капитан может изменить ссылку")
    team.invite = secrets.token_urlsafe(24)
    audit(db, account, "team.rotate", account.id, request, details=f"team={team.id}")
    commit(db)
    return describe(db, team, p.id)
