"""Клиент плагина portal_bridge в CTFd."""
import logging

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import AccountStatus, CtfdLink, CtfdStatus, Participant
from app.security import api_error

log = logging.getLogger(__name__)

_client = httpx.Client(
    base_url=settings.ctfd_url,
    headers={"X-Bridge-Key": settings.bridge_key},
    timeout=httpx.Timeout(10.0, connect=3.0),
)


class CtfdUnavailable(Exception):
    pass


def call(method: str, path: str, *, ip: str | None = None, **kwargs) -> tuple[int, dict]:
    headers = {}
    if ip:
        # CTFd берёт IP участника из X-Forwarded-For: ограничения частоты
        # и журнал считаются по участнику, а не по адресу портала.
        headers["X-Forwarded-For"] = ip
    try:
        resp = _client.request(method, path, headers=headers, **kwargs)
    except httpx.HTTPError as e:
        log.warning("CTFd недоступен: %s", e)
        raise CtfdUnavailable(str(e)) from e
    try:
        body = resp.json()
    except ValueError:
        body = {}
    return resp.status_code, body


def stream_file(path: str, token: str):
    """Открывает поток файла задания из CTFd (ссылка подписана токеном CTFd)."""
    req = _client.build_request("GET", path, params={"token": token})
    return _client.send(req, stream=True)


def ensure_ctfd_user(db: Session, participant: Participant) -> int:
    """Возвращает id участника в CTFd, создавая аккаунт при необходимости."""
    # Все запросы одного участника сериализуются до создания связи и вызова CTFd.
    if db.scalar(select(Participant.id).where(Participant.id == participant.id).with_for_update()) is None:
        raise api_error(404, "not_found", "Участник не найден")
    db.refresh(participant)
    db.refresh(participant.account)
    if participant.account.status == AccountStatus.deleting:
        raise api_error(409, "deleting", "Идёт удаление участника")
    link = participant.ctfd
    if link is None:
        link = CtfdLink(participant_id=participant.id)
        participant.ctfd = link  # через связь, чтобы participant.ctfd сразу видел запись
        db.flush()
    if link.status == CtfdStatus.created and link.ctfd_user_id:
        db.commit()
        return link.ctfd_user_id

    link.attempts += 1
    try:
        payload = {
            "name": participant.nickname,
            "email": f"p{participant.id}@participants.local",
            "bracket": participant.edu_type,
            "banned": participant.account.status == AccountStatus.blocked,
        }
        if link.ctfd_user_id:
            status, body = call("PATCH", f"/bridge/users/{link.ctfd_user_id}", json=payload)
        else:
            status, body = call("POST", "/bridge/users", json=payload)
            if status == 200 and body.get("success"):
                link.ctfd_user_id = body["data"]["id"]
                # После таймаута POST мог уже создать аккаунт со старым профилем.
                status, body = call("PATCH", f"/bridge/users/{link.ctfd_user_id}", json=payload)
    except CtfdUnavailable as e:
        link.status = CtfdStatus.failed
        link.last_error = str(e)[:1000]
        db.commit()
        raise api_error(503, "ctfd_unavailable", "Игровой сервер недоступен, попробуйте позже")

    if status == 200 and body.get("success"):
        link.status = CtfdStatus.created
        link.last_error = None
        db.commit()
        return link.ctfd_user_id

    link.status = CtfdStatus.failed
    link.last_error = f"{status}: {body}"[:1000]
    db.commit()
    if body.get("code") == "name_taken":
        raise api_error(409, "nickname_taken_in_game", "Никнейм занят, смените его в профиле")
    raise api_error(502, "ctfd_error", "Не удалось подготовить игровой аккаунт, сообщите организаторам")


def set_banned(ctfd_user_id: int, banned: bool) -> None:
    try:
        call("PATCH", f"/bridge/users/{ctfd_user_id}", json={"banned": banned})
    except CtfdUnavailable:
        log.error("Не удалось обновить блокировку в CTFd для %s", ctfd_user_id)
