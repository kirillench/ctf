"""Минимальная админка организатора: участники, блокировка, заявки на сброс пароля."""
from datetime import timedelta

from fastapi import APIRouter, Depends, Request, HTTPException
from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app import ctfd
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
    a = db.get(Account, account_id)
    if a is None or a.participant is None:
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


@router.get("/participants")
def participants(request: Request, q: str = "", status: str = "",
                 org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    stmt = select(Account).outerjoin(Participant).where(Account.role == Role.participant)
    if q:
        like = f"%{q.strip()}%"
        stmt = stmt.where(or_(
            Account.email.ilike(like), Participant.last_name.ilike(like),
            Participant.first_name.ilike(like), Participant.nickname.ilike(like),
            Participant.phone.ilike(like), Participant.institution.ilike(like),
        ))
    if status:
        stmt = stmt.where(Participant.profile_status == status)
    accounts = db.scalars(stmt.order_by(Account.created_at.desc()).limit(500)).all()
    audit(db, org, "participants.list", None, request, details=f"q={q!r}")
    db.commit()
    return {"rows": [_participant_row(a) for a in accounts]}


class BlockIn(BaseModel):
    blocked: bool
    reason: str = ""


@router.post("/accounts/{account_id}/block")
def block(account_id: int, data: BlockIn, request: Request,
          org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    a = db.scalar(select(Account).where(Account.id == account_id).with_for_update())
    if a is None or a.role != Role.participant:
        raise api_error(404, "not_found", "Участник не найден")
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
    a = db.get(Account, account_id)
    if a is None or a.participant is None:
        raise api_error(404, "not_found", "Участник не найден")
    if a.participant.profile_status != ProfileStatus.review:
        raise api_error(409, "not_in_review", "Профиль не ожидает проверки")
    a.participant.profile_status = ProfileStatus.ready
    audit(db, org, "profile.approve", a.id, request)
    db.commit()
    return {"success": True}


@router.get("/password-requests")
def password_requests(org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    reqs = db.scalars(
        select(PasswordResetRequest).order_by(PasswordResetRequest.created_at.desc()).limit(200)
    ).all()
    rows = []
    for r in reqs:
        a = db.get(Account, r.account_id) if r.account_id else None
        rows.append({
            "id": r.id,
            "created_at": r.created_at.isoformat(),
            "status": r.status,
            "contact": r.contact,
            "full_name": r.full_name,
            # Звонить нужно на телефон из профиля, а не на контакт из заявки
            "matched": _participant_row(a) if a else None,
        })
    return {"rows": rows}


class ResetIn(BaseModel):
    request_id: int | None = None


@router.post("/accounts/{account_id}/reset-password")
def reset_password(account_id: int, data: ResetIn, request: Request,
                   org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    a = db.get(Account, account_id)
    if a is None or a.role != Role.participant:
        raise api_error(404, "not_found", "Участник не найден")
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
