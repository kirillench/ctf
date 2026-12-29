"""Минимальная админка организатора: участники, блокировка, заявки на сброс пароля."""
from collections import Counter
from io import BytesIO

import xlsxwriter
from fastapi.responses import Response
from datetime import timedelta, timezone

from fastapi import APIRouter, Depends, Request, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictInt
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app import ctfd, deletion, scoring, server_status
from app.db import get_db
from app.models import (
    Account,
    AccountStatus,
    CtfdStatus,
    Participant,
    PasswordResetRequest,
    ProfileStatus,
    Role,
    utcnow,
)
from app.security import (
    api_error,
    audit,
    destroy_all_sessions,
    generate_temp_password,
    hash_password,
    require_organizer,
)
from app.validation import format_phone
from app.routers.me import ProfileIn, profile_view, save_profile

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _editable_account(db: Session, account_id: int) -> Account:
    account = db.get(Account, account_id, with_for_update=True, populate_existing=True)
    if account is None or account.role != Role.participant:
        raise api_error(404, "not_found", "Участник не найден")
    if account.status == AccountStatus.deleting:
        raise api_error(409, "deleting", "Сначала завершите удаление участника")
    return account


class DeleteParticipants(BaseModel):
    model_config = ConfigDict(extra="forbid")
    account_ids: list[StrictInt] = Field(min_length=1, max_length=25)
    confirm_count: StrictInt


@router.post("/participants/delete")
def delete_participants(data: DeleteParticipants, request: Request,
                        org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    ids = data.account_ids
    if (data.confirm_count != len(ids) or len(set(ids)) != len(ids)
            or any(i < 1 or i > 2147483647 for i in ids)):
        raise api_error(422, "selection", "Проверьте список и количество участников")
    deletion.remove(db, org, request, sorted(ids))
    return {"deleted": len(ids)}


@router.get("/accounts/{account_id}/profile")
def get_profile(account_id: int, request: Request,
                org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    a = db.get(Account, account_id)
    if a is None or a.role != Role.participant:
        raise api_error(404, "not_found", "Участник не найден")
    audit(db, org, "profile.read", a.id, request)
    db.commit()
    return profile_view(db, a)


@router.put("/accounts/{account_id}/profile")
def edit_profile(account_id: int, data: ProfileIn, request: Request,
                 org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    a = db.get(Account, account_id)
    if a is None or a.role != Role.participant:
        raise api_error(404, "not_found", "Участник не найден")
    return save_profile(data, request, a, db, editor=org)


@router.post("/accounts/{account_id}/sync")
def sync_account(account_id: int, request: Request,
                 org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    a = _editable_account(db, account_id)
    if a.participant is None:
        raise api_error(404, "not_found", "Участник не найден")
    if a.participant.profile_status != ProfileStatus.ready:
        raise api_error(409, "profile_not_ready", "Сначала заполните и допустите профиль")
    audit(db, org, "account.sync", a.id, request)
    db.commit()
    ctfd.ensure_ctfd_user(db, a.participant)
    return {"success": True}


def _participant_row(a: Account) -> dict:
    p = a.participant
    return {
        "account_id": a.id,
        "email": a.email,
        "status": a.status,
        "role": a.role,
        "created_at": a.created_at.isoformat(),
        "profile_status": p.profile_status if p else None,
        "full_name": " ".join(x for x in (p.last_name, p.first_name, p.middle_name) if x) if p else "",
        "nickname": p.nickname if p else None,
        "phone": format_phone(p.phone) if p else None,
        "edu_type": p.edu_type if p else None,
        "institution": p.institution if p else None,
        "city": p.city if p else None,
        "region": p.region if p else None,
        "grade": p.grade if p else None,
        "ctfd_status": p.ctfd.status if p and p.ctfd else None,
    }


@router.get("/server")
def server(response: Response, org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    # Release the session connection before sampling the other services.
    postgres = db.scalar(select(1)) == 1
    db.commit()
    return {**server_status.snapshot(), "postgres": postgres}


@router.get("/overview")
def overview(org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    """Сводка за семь календарных дней по Москве и текущий состав участников."""
    moscow = timezone(timedelta(hours=3))
    today = utcnow().astimezone(moscow).date()
    days = {(today - timedelta(days=i)).isoformat(): 0 for i in reversed(range(7))}
    regions = Counter()
    groups = Counter()
    states = Counter()
    stmt = select(Account.created_at, Account.status, Participant.edu_type,
                  Participant.region, Participant.profile_status).select_from(Account).outerjoin(
                      Participant).where(Account.role == Role.participant)
    for created, status, group, region, profile in db.execute(stmt):
        day = created.replace(tzinfo=created.tzinfo or timezone.utc).astimezone(moscow).date().isoformat()
        if day in days:
            days[day] += 1
        if region:
            regions[region] += 1
        groups[group or "unknown"] += 1
        states[status if status != AccountStatus.active else profile or "incomplete"] += 1
    pending = db.scalar(select(func.count()).select_from(PasswordResetRequest).where(
        PasswordResetRequest.status == "new"))
    return {"total": sum(states.values()), "groups": groups, "states": states,
            "days": days, "regions": regions.most_common(), "pending": pending}


@router.get("/results")
def results(request: Request, org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    standings = scoring.standings(db)
    output = BytesIO()
    with xlsxwriter.Workbook(output, {"in_memory": True}) as book:
        heading = book.add_format({"bold": True, "font_color": "#FFFFFF", "bg_color": "#522831"})
        for key, title in (("teams", "Команды"), ("personal", "Личный зачёт")):
            sheet = book.add_worksheet(title)
            sheet.freeze_panes(1, 0)
            sheet.set_column("A:C", 16)
            sheet.set_column("B:B", 32)
            sheet.set_column("D:E", 25)
            sheet.write_row(0, 0, ["Место", "Название" if key == "teams" else "Никнейм",
                                   "Баллы", "В том числе бонус", "Команда"], heading)
            rows = scoring.board(standings, key)
            for line, row in enumerate(rows, 1):
                sheet.write_number(line, 0, row["place"])
                sheet.write_string(line, 1, row["name"])
                sheet.write_number(line, 2, row["score"])
                sheet.write_number(line, 3, row["bonus"])
                sheet.write_string(line, 4, row["team"] or "")
            sheet.autofilter(0, 0, len(rows), 4)
    audit(db, org, "results.export", None, request)
    db.commit()
    return Response(content=output.getvalue(),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": "attachment; filename=CyberQuest.xlsx", "Cache-Control": "no-store"})


@router.get("/participants")
def participants(request: Request, q: str = "", status: str = "",
                 org: Account = Depends(require_organizer), db: Session = Depends(get_db),
                 group: str = "", region: str = "", offset: int = 0, limit: int = 500):
    stmt = select(Account).outerjoin(Participant).where(Account.role == Role.participant)
    for token in q.strip()[:254].split()[:6]:
        like = "%" + token.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%"
        stmt = stmt.where(or_(*(column.ilike(like, escape="!") for column in (
            Account.email, Participant.last_name, Participant.first_name, Participant.middle_name,
            Participant.nickname, Participant.phone, Participant.institution, Participant.city, Participant.region))))
    if status in (AccountStatus.blocked, AccountStatus.deleting):
        stmt = stmt.where(Account.status == status)
    elif status:
        stmt = stmt.where(Account.status == AccountStatus.active,
                          func.coalesce(Participant.profile_status, "incomplete") == status)
    if group:
        stmt = stmt.where(Participant.edu_type == group)
    if region:
        stmt = stmt.where(Participant.region == region)
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    stmt = stmt.options(joinedload(Account.participant).joinedload(Participant.ctfd))
    accounts = db.scalars(stmt.order_by(Account.created_at.desc(), Account.id.desc())
                          .offset(max(0, offset)).limit(max(1, min(500, limit)))).all()
    audit(db, org, "participants.list", None, request, details=f"search={bool(q)}, offset={offset}")
    result = {"total": total, "rows": [_participant_row(a) for a in accounts]}
    db.commit()
    return result


class BlockIn(BaseModel):
    blocked: bool
    reason: str = ""


@router.post("/accounts/{account_id}/block")
def block(account_id: int, data: BlockIn, request: Request,
          org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    a = _editable_account(db, account_id)
    a.status = AccountStatus.blocked if data.blocked else AccountStatus.active
    a.blocked_reason = data.reason.strip()[:500] or None if data.blocked else None
    if data.blocked:
        destroy_all_sessions(db, a.id)
    p = a.participant
    if p and p.ctfd:
        p.ctfd.status = CtfdStatus.pending
    audit(db, org, "account.block" if data.blocked else "account.unblock", a.id, request, data.reason)
    db.commit()
    if p and p.ctfd:
        try:
            ctfd.ensure_ctfd_user(db, p)
        except HTTPException:
            pass
    return {"success": True}


@router.post("/accounts/{account_id}/approve")
def approve(account_id: int, request: Request,
            org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    """Допуск к заданиям, если включена ручная проверка профилей."""
    a = _editable_account(db, account_id)
    if a.participant is None:
        raise api_error(404, "not_found", "Участник не найден")
    if a.participant.profile_status != ProfileStatus.review:
        raise api_error(409, "not_in_review", "Профиль не ожидает проверки")
    a.participant.profile_status = ProfileStatus.ready
    audit(db, org, "profile.approve", a.id, request)
    db.commit()
    return {"success": True}


@router.get("/password-requests")
def password_requests(org: Account = Depends(require_organizer), db: Session = Depends(get_db),
                      status: str = "", offset: int = 0, limit: int = 200):
    stmt = select(PasswordResetRequest)
    if status:
        stmt = stmt.where(PasswordResetRequest.status == status)
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    reqs = db.scalars(stmt.order_by(PasswordResetRequest.created_at.desc(), PasswordResetRequest.id.desc())
                      .offset(max(0, offset)).limit(max(1, min(200, limit)))).all()
    ids = {r.account_id for r in reqs if r.account_id}
    accounts = {a.id: a for a in db.scalars(select(Account).options(
        joinedload(Account.participant).joinedload(Participant.ctfd)
    ).where(Account.role == Role.participant, Account.id.in_(ids)))}
    rows = []
    for r in reqs:
        a = accounts.get(r.account_id)
        rows.append({
            "id": r.id,
            "created_at": r.created_at.isoformat(),
            "status": r.status,
            "contact": r.contact,
            "full_name": r.full_name,
            # Звонить нужно на телефон из профиля, а не на контакт из заявки
            "matched": _participant_row(a) if a else None,
        })
    return {"rows": rows, "total": total}


class ResetIn(BaseModel):
    request_id: int | None = None


@router.post("/accounts/{account_id}/reset-password")
def reset_password(account_id: int, data: ResetIn, request: Request,
                   org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    a = _editable_account(db, account_id)
    temp = generate_temp_password()
    a.password_hash = hash_password(temp)
    a.must_change_password = True
    a.temp_password_expires_at = utcnow() + timedelta(hours=24)
    destroy_all_sessions(db, a.id)
    if data.request_id:
        r = db.get(PasswordResetRequest, data.request_id)
        if r:
            r.status, r.handled_by, r.handled_at = "done", org.id, utcnow()
    audit(db, org, "account.reset_password", a.id, request)
    db.commit()
    # Пароль показывается организатору один раз и нигде не хранится в открытом виде
    return {"temp_password": temp, "expires_in_hours": 24}


@router.post("/password-requests/{request_id}/reject")
def reject_request(request_id: int, request: Request,
                   org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    r = db.get(PasswordResetRequest, request_id)
    if r is None:
        raise api_error(404, "not_found", "Заявка не найдена")
    r.status, r.handled_by, r.handled_at = "rejected", org.id, utcnow()
    audit(db, org, "password_request.reject", r.account_id, request)
    db.commit()
    return {"success": True}
