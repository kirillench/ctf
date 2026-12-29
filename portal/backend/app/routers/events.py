from fastapi import APIRouter, Depends, Request
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from app import competition
from app.db import get_db
from app.models import Account, Bulletin, EventSchedule, utcnow
from app.security import api_error, audit, current_account, require_organizer

router = APIRouter(prefix="/api", tags=["event"])


def conflict():
    return api_error(409, "stale", "Данные уже изменены. Обновите страницу перед сохранением.")


def commit(db: Session):
    try:
        db.commit()
    except (StaleDataError, IntegrityError):
        db.rollback()
        raise conflict()


class ScheduleIn(BaseModel):
    start: AwareDatetime | None
    end: AwareDatetime | None
    tasks_visible: bool | None = None
    version: int = Field(ge=0)


@router.put("/admin/schedule")
def schedule(data: ScheduleIn, request: Request, org: Account = Depends(require_organizer),
             db: Session = Depends(get_db)):
    start, end = competition.utc(data.start), competition.utc(data.end)
    if start and end and end <= start:
        raise api_error(422, "order", "Финиш должен быть позже старта")
    row = db.get(EventSchedule, 1, with_for_update=True)
    if data.version != (row.version if row else 0):
        raise conflict()
    if not row:
        row = EventSchedule(id=1)
        db.add(row)
    row.start, row.end = start, end
    if data.tasks_visible is not None:
        row.tasks_visible = data.tasks_visible
    audit(db, org, "schedule.update", None, request,
          details=f"start={start}, end={end}, tasks_visible={row.tasks_visible}")
    commit(db)
    return competition.info(db)


class BulletinIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=120)
    body: str = Field(min_length=1, max_length=3000)
    published: bool
    version: int = Field(ge=0)


def serialize(item: Bulletin):
    return {"id": item.id, "title": item.title, "body": item.body,
            "published_at": competition.utc(item.published_at), "version": item.version}


@router.get("/admin/announcements")
def all_posts(org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    return [serialize(item) for item in db.scalars(select(Bulletin).order_by(Bulletin.id.desc()))]


@router.get("/announcements")
def feed(account: Account = Depends(current_account), db: Session = Depends(get_db)):
    published = select(Bulletin).where(Bulletin.published_at.is_not(None)).order_by(
        Bulletin.published_at.desc(), Bulletin.id.desc())
    return {"items": [serialize(item) for item in db.scalars(published)],
            "competition": competition.info(db)}


@router.post("/admin/announcements")
@router.put("/admin/announcements/{item_id}")
def save_post(data: BulletinIn, request: Request, item_id: int | None = None,
              org: Account = Depends(require_organizer), db: Session = Depends(get_db)):
    if item_id is None:
        if data.version:
            raise conflict()
        item = Bulletin()
        db.add(item)
    else:
        item = db.get(Bulletin, item_id, with_for_update=True)
        if not item or item.version != data.version:
            raise conflict()
    item.title, item.body = data.title, data.body
    item.published_at = utcnow() if data.published else None
    db.flush()
    audit(db, org, "announcement.publish" if data.published else "announcement.draft",
          None, request, details=f"id={item.id}")
    commit(db)
    return serialize(item)
