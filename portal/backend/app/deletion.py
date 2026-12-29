"""Удаление из двух независимых БД. Статус deleting сохраняется до подтверждения CTFd."""

from fastapi import Request
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app import ctfd, roster
from app.models import (
    Account, AccountStatus, AuditLog, CtfdLink, Participant,
    PasswordResetRequest, Role, UserSession,
)
from app.security import api_error, audit


def _lock_selection(db: Session, ids: list[int]):
    accounts = db.scalars(select(Account).where(Account.id.in_(ids), Account.role == Role.participant)
                          .order_by(Account.id).with_for_update().execution_options(populate_existing=True)).all()
    if len(accounts) != len(ids):
        raise api_error(409, "selection_changed", "Список изменился или содержит организаторов. Обновите страницу.")
    # Тот же порядок блокировок, что при правке профиля и создании игрока.
    pids = db.scalars(select(Participant.id).where(Participant.account_id.in_(ids))
                      .order_by(Participant.id).with_for_update()).all()
    links = dict(db.execute(select(CtfdLink.participant_id, CtfdLink.ctfd_user_id)
                            .where(CtfdLink.participant_id.in_(pids))).all())
    known = [uid for uid in links.values() if uid is not None]
    if len(set(known)) != len(known) or db.scalar(select(CtfdLink.id).where(
            CtfdLink.ctfd_user_id.in_(known), CtfdLink.participant_id.not_in(pids)).limit(1)):
        raise api_error(409, "shared_player", "Обнаружена неоднозначная связь с игровым аккаунтом")
    return accounts, [{"participant_id": pid, "user_id": links.get(pid)} for pid in pids]


def _bridge(players: list[dict], *, check: bool):
    if not players:
        return
    try:
        code, result = ctfd.call("POST", "/bridge/users/delete", json={"players": players, "check": check})
    except ctfd.CtfdUnavailable:
        code, result = 503, {}
    if code == 409:
        raise api_error(409, "game_conflict", "Данные игрового аккаунта не совпадают. Проверьте связь с CTFd.")
    if not (code == 200 and isinstance(result, dict) and result.get("success") is True
            and result.get("check") is check and result.get("processed") == len(players)):
        message = ("Не удалось проверить игровые аккаунты. Повторите позже." if check else
                   "CTFd не подтвердил удаление. Обновите список и завершите удаление отмеченных аккаунтов.")
        raise api_error(503, "game_unavailable", message)


def remove(db: Session, org: Account, request: Request, ids: list[int]) -> None:
    accounts, players = _lock_selection(db, ids)
    _bridge(players, check=True)
    for account in accounts:
        if account.status != AccountStatus.deleting:
            account.status = AccountStatus.deleting
            audit(db, org, "account.delete_requested", account.id, request, f"account_id={account.id}")
    db.execute(delete(UserSession).where(UserSession.account_id.in_(ids)))
    # Если ответ потеряется после фиксации в CTFd, игрок не сможет заново
    # подключиться. Повторное удаление тех же ID завершит операцию.
    db.commit()

    accounts, players = _lock_selection(db, ids)
    if any(a.status != AccountStatus.deleting for a in accounts):
        raise api_error(409, "selection_changed", "Статус изменился. Обновите список.")
    roster.remove_members(db, [p["participant_id"] for p in players])
    db.execute(delete(PasswordResetRequest).where(PasswordResetRequest.account_id.in_(ids)))
    # В прежних записях могли быть IP участника и произвольная причина блокировки.
    db.execute(update(AuditLog).where(AuditLog.actor_id.in_(ids)).values(ip=None, details=None))
    db.execute(update(AuditLog).where(
        AuditLog.target_account_id.in_(ids), AuditLog.action != "account.delete_requested"
    ).values(details=None))
    for account_id in ids:
        audit(db, org, "account.delete", None, request, f"account_id={account_id}")
    # Доверяем каскадам PostgreSQL (профили, сессии, согласия, связи CTFd).
    db.execute(delete(Account).where(Account.id.in_(ids), Account.role == Role.participant))
    db.flush()
    _bridge(players, check=False)
    db.commit()
