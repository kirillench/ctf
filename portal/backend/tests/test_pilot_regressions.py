from datetime import timedelta
from pathlib import Path
import importlib.util

import pytest
from fastapi import HTTPException, Response
from fastapi.testclient import TestClient
from sqlalchemy import BigInteger, create_engine, select
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from starlette.requests import Request

from app import ctfd
from app import directory
from app.config import settings
from app.db import Base, get_db
from app.main import app
from app.models import Account, Consent, CtfdLink, Membership, Participant, Team, utcnow
from app.routers import auth, me, tasks
from app.security import current_account


@compiles(BigInteger, "sqlite")
def sqlite_big_integer(element, compiler, **kwargs):
    # SQLite requires the exact INTEGER type for generated primary keys.
    return "INTEGER"


@pytest.fixture
def db():
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as session:
        account = Account(email="student@example.org", password_hash="test-hash")
        participant = Participant(
            account=account, first_name="Иван", last_name="Иванов", nickname="player",
            phone="+79123456789", edu_type="school", region="Рязанская область",
            city="Рязань", institution="Школа 1", grade=9, profile_status="ready",
        )
        session.add_all([account, participant])
        session.flush()
        session.add(Consent(account_id=account.id, document="personal_data", version=settings.pd_consent_version))
        session.commit()
        yield session
    engine.dispose()


@pytest.fixture
def http_request():
    return Request({"type": "http", "method": "POST", "path": "/api/me/profile", "headers": [],
                    "client": ("192.0.2.1", 1234)})


def test_paid_hint_is_rejected_after_finish(db, http_request, monkeypatch):
    db.add(Team(id=1, name="Solo", name_key="solo", invite="s"*32))
    db.flush()
    db.add(Membership(participant_id=1, team_id=1, slot=1))
    db.commit()
    monkeypatch.setattr(settings, "competition_start", None)
    monkeypatch.setattr(settings, "competition_end", utcnow() - timedelta(minutes=1))
    monkeypatch.setattr(ctfd, "call", lambda *a, **k: pytest.fail("Hint http_request reached CTFd after finish"))
    with pytest.raises(HTTPException) as exc:
        tasks.unlock_hint(1, 2, http_request, db.get(Account, 1), db)
    assert exc.value.detail["code"] == "finished"


def test_sync_failure_is_saved_and_retried_with_latest_profile(db, monkeypatch):
    p = db.get(Participant, 1)
    p.ctfd = CtfdLink(ctfd_user_id=42, status="pending")
    db.commit()
    def unavailable(*args, **kwargs):
        raise ctfd.CtfdUnavailable("offline")
    monkeypatch.setattr(ctfd, "call", unavailable)
    with pytest.raises(HTTPException):
        ctfd.ensure_ctfd_user(db, p)
    assert p.ctfd.status == "failed"
    assert p.ctfd.ctfd_user_id == 42
    p.nickname = "updated_player"
    p.edu_type = "college"
    db.commit()
    calls = []
    def success(method, path, **kwargs):
        calls.append((method, path, kwargs["json"]))
        return 200, {"success": True}
    monkeypatch.setattr(ctfd, "call", success)
    assert ctfd.ensure_ctfd_user(db, p) == 42
    assert p.ctfd.status == "created"
    assert calls == [("PATCH", "/bridge/users/42", {
        "name": "updated_player", "email": "p1@participants.local", "bracket": "college", "banned": False,
    })]


def test_user_creation_retry_reconciles_existing_remote_user(db, monkeypatch):
    calls = []
    def success(method, path, **kwargs):
        calls.append(method)
        return 200, {"success": True, "data": {"id": 42, "existed": True}}
    monkeypatch.setattr(ctfd, "call", success)
    p = db.get(Participant, 1)
    assert ctfd.ensure_ctfd_user(db, p) == 42
    assert ctfd.ensure_ctfd_user(db, p) == 42
    assert calls == ["POST", "PATCH"]
    assert len(db.scalars(select(CtfdLink)).all()) == 1


def test_profile_change_preserves_failed_sync_for_retry(db, http_request, monkeypatch):
    monkeypatch.setattr(settings, "competition_start", None)
    monkeypatch.setattr(settings, "profile_moderation", False)
    p = db.get(Participant, 1)
    p.ctfd = CtfdLink(ctfd_user_id=42, status="created")
    db.commit()
    def unavailable(*args, **kwargs):
        raise ctfd.CtfdUnavailable("offline")
    monkeypatch.setattr(ctfd, "call", unavailable)
    data = me.ProfileIn(
        last_name="Иванов", first_name="Иван", nickname="new_player", phone=p.phone,
        edu_type="college", region=p.region, city=p.city, institution="Колледж 1", grade=2,
    )
    result = me.save_profile(data, http_request, p.account, db)
    assert result["profile"]["nickname"] == "new_player"
    assert result["profile"]["edu_type"] == "college"
    assert not result["ctfd_ready"]
    assert p.ctfd.status == "failed"


def test_successful_logins_do_not_consume_failure_budget(db, http_request, monkeypatch):
    limits = []
    monkeypatch.setattr(auth, "rate_limit", lambda key, **kwargs: limits.append((key, kwargs)))
    monkeypatch.setattr(auth, "verify_password", lambda *args: True)
    monkeypatch.setattr(auth, "create_session", lambda *args: None)
    for _ in range(40):
        auth.login(auth.LoginIn(login="student@example.org", password="correct"), http_request, Response(), db)
    failures = [kwargs for key, kwargs in limits if key.startswith("login_failed:")]
    assert len(failures) == 40
    assert all(kwargs["increment"] is False for kwargs in failures)
    assert all(kwargs["limit"] == settings.login_ip_limit for key, kwargs in limits if key.startswith("login:"))


def test_participant_cannot_edit_as_organizer_or_bypass_profile_lock(db, monkeypatch):
    monkeypatch.setattr(settings, "competition_start", utcnow() - timedelta(minutes=1))
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[current_account] = lambda: db.get(Account, 1)
    payload = {"last_name": "Петров", "first_name": "Иван"}
    try:
        with TestClient(app) as client:
            headers = {"X-Requested-With": "portal"}
            assert client.put("/api/admin/accounts/1/profile", json=payload, headers=headers).status_code == 403
            response = client.put("/api/me/profile?staff_edit=true", json=payload, headers=headers)
            assert response.status_code == 403
            assert response.json()["detail"]["code"] == "profile_locked"
    finally:
        app.dependency_overrides.clear()


def test_legacy_catalog_is_complete_and_original_files_match():
    # В образе путь короче (/app/tests), а родитель корня остаётся корнем.
    backend = Path(__file__).resolve().parent.parent
    root = backend.parent.parent
    script = root / "scripts/import_legacy_tasks.py"
    # The backend Docker image contains only the backend. Archive checks run from the checkout.
    if not script.exists():
        pytest.skip("Archive is mounted in the CTFd container")
    spec = importlib.util.spec_from_file_location("legacy_import", script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    catalog = module.load_catalog(root / "tasks/cyberquest-2026")
    assert len(catalog) == 26
    assert sum(task["status"] == "ready" for task in catalog) == 5

def test_directory_search_is_scoped_to_city_and_type(monkeypatch):
    monkeypatch.setattr(directory, "catalog", lambda: {
        "Регион": {"Город": {"school": ["Школа № 1"], "college": ["Колледж № 1"]}},
    })
    assert directory.options("institution", "Регион", "Город", "school", "№ 1") == ["Школа № 1"]
    assert directory.options("institution", "Регион", "Другой город", "school", "") == []


@pytest.mark.parametrize("group", ["school", "college"])
def test_scoreboard_includes_team_and_personal_results(db, http_request, monkeypatch, group):
    account = db.get(Account, 1)
    p = account.participant
    p.edu_type = group
    p.ctfd = CtfdLink(ctfd_user_id=42, status="created")
    team = Team(name="Test", name_key="test", invite="example")
    db.add(team)
    db.flush()
    db.add(Membership(participant_id=p.id, team_id=team.id, slot=1))
    db.commit()
    monkeypatch.setattr(tasks.competition, "phase", lambda db: "running")
    monkeypatch.setattr(tasks.scoring, "ledger", lambda: {"tasks": [[1, 100]], "solves": [[1, 42, 1]]})
    board = tasks.scoreboard(http_request, account, db)
    assert board["teams"][0]["name"] == "Test"
    assert board["teams"][0]["score"] == 550
    assert board["personal"] == board["members"]
    assert board["personal"][0]["name"] == "player"
    assert board["personal"][0]["bonus"] == 50
    assert board["personal"][0]["me"] is True


def test_profile_validates_catalog_location_and_accepts_manual_entry(db, http_request, monkeypatch):
    account = db.get(Account, 1)
    monkeypatch.setattr(settings, "competition_start", None)
    monkeypatch.setattr(settings, "profile_moderation", True)
    monkeypatch.setattr(directory, "catalog", lambda: {
        "Рязанская область": {"Рязань": {"school": ["Школа № 1"]}},
    })
    values = me.profile_view(db, account)["profile"]
    profile = me.ProfileIn(**{**values, "middle_name": ""})
    profile.institution_from_catalog = True
    profile.institution = "Другая школа"
    with pytest.raises(HTTPException) as exc:
        me.save_profile(profile, http_request, account, db)
    assert exc.value.status_code == 422
    assert exc.value.detail["errors"][0]["field"] == "institution"
    profile.institution_from_catalog = False
    saved = me.save_profile(profile, http_request, account, db)
    assert saved["profile"]["institution"] == "Другая школа"
