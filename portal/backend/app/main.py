import logging

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import select

from app import competition
from app import directory
from app.config import settings
from app.db import SessionLocal, get_db
from app.models import Account, Role
from app.routers import admin, auth, events, me, tasks, teams
from app.security import hash_password

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("portal")

app = FastAPI(title="CTF Portal", docs_url=None, redoc_url=None, openapi_url=None)

UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


@app.middleware("http")
async def csrf_guard(request: Request, call_next):
    """
    Защита от CSRF: изменяющие запросы принимаются только с заголовком,
    который браузер не позволит выставить чужому сайту без CORS (а CORS выключен).
    Вместе с cookie SameSite=Lax этого достаточно.
    """
    if request.method in UNSAFE_METHODS and request.url.path.startswith("/api/"):
        if request.headers.get("x-requested-with") != "portal":
            return JSONResponse(
                {"detail": {"code": "csrf", "message": "Запрос отклонён"}}, status_code=403
            )
    return await call_next(request)


@app.exception_handler(RequestValidationError)
async def on_validation_error(request: Request, exc: RequestValidationError):
    return JSONResponse(
        {"detail": {"code": "validation", "message": "Некорректный запрос", "errors": []}},
        status_code=422,
    )


@app.exception_handler(HTTPException)
async def on_http_error(request: Request, exc: HTTPException):
    detail = exc.detail if isinstance(exc.detail, dict) else {"code": "error", "message": str(exc.detail)}
    return JSONResponse({"detail": detail}, status_code=exc.status_code)


app.include_router(auth.router)
app.include_router(directory.router)
app.include_router(me.router)
app.include_router(tasks.router)
app.include_router(admin.router)
app.include_router(events.router)
app.include_router(teams.router)


@app.get("/api/competition")
def competition_info(db=Depends(get_db)):
    return competition.info(db)


@app.get("/api/health")
def health():
    return {"ok": True}


@app.on_event("startup")
def bootstrap_admin():
    """Создаёт первого организатора из переменных окружения, если его ещё нет."""
    email, password = settings.bootstrap_admin_email, settings.bootstrap_admin_password
    if not (email and password):
        return
    with SessionLocal() as db:
        if db.scalar(select(Account.id).where(Account.email == email.lower())):
            return
        db.add(Account(email=email.lower(), password_hash=hash_password(password), role=Role.admin))
        db.commit()
        log.info("Создан организатор %s", email)
