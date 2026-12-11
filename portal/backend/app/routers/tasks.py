"""Задания в личном кабинете. Всё идёт через плагин portal_bridge в CTFd."""
from urllib.parse import quote

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import competition, ctfd
from app.db import get_db
from app.models import Account, Participant, ProfileStatus
from app.security import api_error, client_ip, current_account, rate_limit

router = APIRouter(prefix="/api", tags=["tasks"])

ATTEMPT_MESSAGES = {
    "correct": "Верно! Задание решено.",
    "partial": "Часть ответа верна.",
    "incorrect": "Неверный флаг.",
    "already_solved": "Вы уже решили это задание.",
    "paused": "Соревнование приостановлено.",
    "ratelimited": "Слишком часто. Подождите немного и попробуйте снова.",
}


def _participant_ready(account: Account) -> Participant:
    """Допуск к заданиям: профиль заполнен и проверен, соревнование началось."""
    p = account.participant
    if p is None:
        raise api_error(403, "not_participant", "Задания доступны только участникам")
    if p.profile_status == ProfileStatus.incomplete:
        raise api_error(403, "profile_incomplete", "Заполните профиль, чтобы открыть задания")
    if p.profile_status == ProfileStatus.review:
        raise api_error(403, "profile_review", "Профиль на проверке у организаторов")
    phase = competition.phase()
    if phase == "before":
        raise api_error(403, "not_started", "Соревнование ещё не началось")
    return p


def _ctfd_id(db: Session, p: Participant) -> int:
    return ctfd.ensure_ctfd_user(db, p)


def _bridge(method: str, path: str, request: Request, **kwargs) -> tuple[int, dict]:
    try:
        return ctfd.call(method, path, ip=client_ip(request), **kwargs)
    except ctfd.CtfdUnavailable:
        raise api_error(503, "ctfd_unavailable", "Игровой сервер недоступен, попробуйте позже")


def _raise_for_bridge(status: int, body: dict) -> None:
    if status == 404:
        raise api_error(404, "not_found", "Задание не найдено")
    if status == 403:
        raise api_error(403, "forbidden", "Задание недоступно")
    raise api_error(502, "ctfd_error", "Ошибка игрового сервера")


@router.get("/tasks")
def list_tasks(request: Request, account: Account = Depends(current_account), db: Session = Depends(get_db)):
    p = _participant_ready(account)
    uid = _ctfd_id(db, p)
    status, body = _bridge("GET", f"/bridge/users/{uid}/challenges", request)
    if status != 200 or not body.get("success"):
        _raise_for_bridge(status, body)
    tasks = [
        {
            "id": c["id"],
            "name": c["name"],
            "category": c.get("category") or "Без категории",
            "value": c.get("value"),
            "solves": c.get("solves"),
            "solved": bool(c.get("solved_by_me")),
            "locked": c.get("type") == "hidden",
        }
        for c in body["data"]
    ]
    return {"tasks": tasks, "competition": competition.info()}


def _get_task(request: Request, uid: int, task_id: int) -> dict:
    status, body = _bridge("GET", f"/bridge/users/{uid}/challenges/{task_id}", request)
    if status != 200 or not body.get("success"):
        _raise_for_bridge(status, body)
    return body["data"]


@router.get("/tasks/{task_id}")
def get_task(task_id: int, request: Request, account: Account = Depends(current_account),
             db: Session = Depends(get_db)):
    p = _participant_ready(account)
    uid = _ctfd_id(db, p)
    c = _get_task(request, uid, task_id)
    if c.get("type") == "hidden":
        raise api_error(403, "locked", "Сначала решите предыдущие задания")
    return {
        "id": c["id"],
        "name": c["name"],
        "category": c.get("category"),
        "value": c.get("value"),
        "description_html": c.get("description_html") or "",
        "connection_info": c.get("connection_info"),
        "attribution": c.get("attribution"),
        "max_attempts": c.get("max_attempts") or 0,
        "attempts": c.get("attempts") or 0,
        "solves": c.get("solves"),
        "solved": bool(c.get("solved_by_me")),
        "type": c.get("type"),
        "files": [{"index": i, "name": f["name"]} for i, f in enumerate(c.get("files", []))],
        "hints": [
            {"id": h["id"], "cost": h.get("cost") or 0, "title": h.get("title"),
             "content": h.get("content"), "unlocked": "content" in h}
            for h in c.get("hints", [])
        ],
        "can_submit": competition.phase() == "running",
    }


@router.get("/tasks/{task_id}/files/{index}")
def download_file(task_id: int, index: int, request: Request,
                  account: Account = Depends(current_account), db: Session = Depends(get_db)):
    p = _participant_ready(account)
    uid = _ctfd_id(db, p)
    files = _get_task(request, uid, task_id).get("files", [])
    if not 0 <= index < len(files):
        raise api_error(404, "not_found", "Файл не найден")
    f = files[index]
    try:
        upstream = ctfd.stream_file(f["path"], f["token"])
    except Exception:
        raise api_error(503, "ctfd_unavailable", "Игровой сервер недоступен, попробуйте позже")
    if upstream.status_code != 200:
        upstream.close()
        raise api_error(404, "not_found", "Файл не найден")

    def body():
        try:
            yield from upstream.iter_bytes()
        finally:
            upstream.close()

    return StreamingResponse(
        body(),
        media_type="application/octet-stream",
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(f['name'])}"},
    )


class AttemptIn(BaseModel):
    flag: str = ""


@router.post("/tasks/{task_id}/attempt")
def attempt(task_id: int, data: AttemptIn, request: Request,
            account: Account = Depends(current_account), db: Session = Depends(get_db)):
    p = _participant_ready(account)
    if competition.phase() != "running":
        raise api_error(403, "finished", "Соревнование завершено, флаги не принимаются")
    flag = data.flag.strip()
    if not flag or len(flag) > 500:
        raise api_error(422, "validation", "Введите флаг")
    # Дополнительно к лимиту CTFd: защита от перебора по аккаунту
    rate_limit(f"attempt:{account.id}", limit=20, window_seconds=60)

    uid = _ctfd_id(db, p)
    status, body = _bridge(
        "POST", f"/bridge/users/{uid}/attempt", request,
        json={"challenge_id": task_id, "submission": flag},
    )
    if status == 429:
        return {"status": "ratelimited", "message": ATTEMPT_MESSAGES["ratelimited"]}
    if status == 403 and (body.get("data") or {}).get("status") == "ratelimited":
        # CTFd так отвечает, когда попытки по заданию закончились
        return {"status": "no_attempts", "message": "Попытки по этому заданию закончились."}
    if status not in (200, 403) or "data" not in body:
        _raise_for_bridge(status, body)
    result = body["data"].get("status", "incorrect")
    return {"status": result, "message": ATTEMPT_MESSAGES.get(result, body["data"].get("message", ""))}


@router.post("/tasks/{task_id}/hints/{hint_id}/unlock")
def unlock_hint(task_id: int, hint_id: int, request: Request,
                account: Account = Depends(current_account), db: Session = Depends(get_db)):
    p = _participant_ready(account)
    if competition.phase() != "running":
        raise api_error(403, "finished", "Соревнование завершено, покупка подсказок закрыта")
    uid = _ctfd_id(db, p)
    task = _get_task(request, uid, task_id)
    if hint_id not in {h["id"] for h in task.get("hints", [])}:
        raise api_error(404, "not_found", "Подсказка не найдена")
    status, body = _bridge(
        "POST", f"/bridge/users/{uid}/unlocks", request,
        json={"target": hint_id, "type": "hints"},
    )
    if status == 400 and "score" in (body.get("errors") or {}):
        raise api_error(400, "not_enough_points", "Недостаточно баллов для подсказки")
    if status != 200 or not body.get("success"):
        _raise_for_bridge(status, body)
    return {"success": True}


@router.get("/scoreboard")
def scoreboard(request: Request, account: Account = Depends(current_account), db: Session = Depends(get_db)):
    p = _participant_ready(account)
    if p.edu_type not in ("school", "college"):
        raise api_error(403, "unknown_bracket", "Для рейтинга нужна зачётная группа")
    uid = _ctfd_id(db, p)
    status, body = _bridge("GET", "/bridge/scoreboard", request, params={"bracket": p.edu_type})
    if status != 200 or not body.get("success"):
        _raise_for_bridge(status, body)
    rows = [
        {"place": r["place"], "name": r["name"], "score": r["score"], "me": r["user_id"] == uid}
        for r in body["data"]
    ]
    return {"bracket": p.edu_type, "rows": rows}
