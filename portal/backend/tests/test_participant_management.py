from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import BigInteger, create_engine, event, select, delete
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app import ctfd
from app.config import settings
from app.db import Base, get_db
from app.main import app
from app.models import (
    Account, AuditLog, Consent, CtfdLink, Membership, Participant, PasswordResetRequest,
    Team, UserSession, utcnow,
)
from app.security import current_account


@compiles(BigInteger, "sqlite")
def integer(element, compiler, **kwargs):
    return "INTEGER"


@pytest.fixture
def site(monkeypatch):
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    event.listen(engine, "connect", lambda conn, _: conn.execute("PRAGMA foreign_keys=ON"))
    Base.metadata.create_all(engine)
    monkeypatch.setattr(settings, "bootstrap_admin_email", None)
    monkeypatch.setattr(settings, "competition_start", None)
    monkeypatch.setattr(settings, "competition_end", None)
    with Session(engine, expire_on_commit=False) as db:
        for i, role in enumerate(["organizer", "admin"] + ["participant"] * 4, 1):
            a = Account(id=i, email=f"user{i}@example.org", password_hash="dummy", role=role)
            if role == "participant":
                a.participant = Participant(id=i+10, profile_status="ready", nickname=f"player{i}",
                                            phone=f"+7900000000{i}", edu_type="school")
                if i != 6:
                    a.participant.ctfd = CtfdLink(ctfd_user_id=i+20, status="created")
            db.add(a)
        db.add(Team(id=1, name="Test", name_key="test", invite="a"*32))
        db.add(Team(id=2, name="Other", name_key="other", invite="b"*32))
        db.flush()
        for i in range(3, 7):
            db.add(Membership(participant_id=i+10, team_id=1 if i < 6 else 2,
                              slot=i-2 if i < 6 else 1, joined_at=utcnow()+timedelta(seconds=i)))
        db.add_all([
            UserSession(account_id=3, token_hash="fake", expires_at=utcnow()+timedelta(days=1)),
            Consent(account_id=3, document="rules", version="1"),
            PasswordResetRequest(account_id=3, full_name="Test", contact="test"),
            AuditLog(actor_id=1, action="account.block", target_account_id=3, details="private"),
            AuditLog(actor_id=3, action="team.create", ip="192.0.2.1"),
        ])
        db.commit()

        def db_override():
            try:
                yield db
            finally:
                db.rollback()
                db.expire_all()

        actor = [1]
        app.dependency_overrides[get_db] = db_override
        app.dependency_overrides[current_account] = lambda: db.get(Account, actor[0])
        calls = []

        def bridge(method, path, json=None, **kwargs):
            assert method == "POST" and path == "/bridge/users/delete"
            calls.append(json)
            return 200, {"success": True, "check": json["check"], "processed": len(json["players"])}

        monkeypatch.setattr(ctfd, "call", bridge)
        try:
            with TestClient(app, headers={"X-Requested-With": "portal"}) as client:
                yield client, db, actor, calls
        finally:
            app.dependency_overrides.clear()
    engine.dispose()


def remove(client, ids, count=None):
    return client.post("/api/admin/participants/delete",
                       json={"account_ids": ids, "confirm_count": len(ids) if count is None else count})


def test_team_is_required_before_any_task_data(site):
    client, db, actor, calls = site
    db.execute(delete(Membership).where(Membership.participant_id == 13))
    db.commit()
    actor[0] = 3
    admission = client.get("/api/me").json()
    assert admission["team_size"] == 0 and not admission["task_access_ready"]
    responses = [
        client.get("/api/tasks"), client.get("/api/tasks/1"), client.get("/api/tasks/1/files/0"),
        client.post("/api/tasks/1/attempt", json={"flag": "test"}),
        client.post("/api/tasks/1/hints/1/unlock"),
    ]
    assert all(r.status_code == 403 and r.json()["detail"]["code"] == "team_required" for r in responses)
    assert calls == []
    assert client.post("/api/team", json={"name": "Solo"}).status_code == 200
    admission = client.get("/api/me").json()
    assert admission["team_size"] == 1 and admission["task_access_ready"]


@pytest.mark.parametrize("size", [1, 5])
def test_team_admission_accepts_one_to_five_people(site, monkeypatch, size):
    client, db, actor, calls = site
    db.execute(delete(Membership).where(Membership.team_id == 1))
    db.add(Membership(participant_id=13, team_id=1, slot=1))
    for i in range(1, size):
        account = Account(email=f"extra{i}@example.org", password_hash="dummy")
        account.participant = Participant(nickname=f"extra{i}", profile_status="ready")
        db.add(account)
        db.flush()
        db.add(Membership(participant_id=account.participant.id, team_id=1, slot=i+1))
    db.commit()
    actor[0] = 3
    monkeypatch.setattr(ctfd, "call", lambda *a, **k: (200, {"success": True, "data": [], "tasks": [], "solves": []}))
    admission = client.get("/api/me").json()
    assert admission["team_size"] == size and admission["task_access_ready"]
    assert client.get("/api/tasks").status_code == 200


def test_single_delete_cascades_and_frees_identity(site):
    client, db, actor, calls = site
    assert remove(client, [3]).json() == {"deleted": 1}
    assert [c["check"] for c in calls] == [True, False]
    assert calls[1]["players"] == [{"participant_id": 13, "user_id": 23}]
    assert db.get(Account, 3) is None and db.get(Participant, 13) is None
    for model in (Consent, PasswordResetRequest, UserSession):
        assert db.scalar(select(model)) is None
    assert db.scalar(select(CtfdLink).where(CtfdLink.participant_id == 13)) is None
    assert db.get(Membership, 14).slot == 1
    assert db.get(Team, 1).invite != "a"*32
    logs = {row.action: row for row in db.scalars(select(AuditLog))}
    assert logs["account.delete"].actor_id == 1
    assert logs["account.delete"].details == "account_id=3"
    assert logs["account.block"].details is None
    assert logs["team.create"].ip is None
    db.add(Account(email="user3@example.org", password_hash="dummy",
                   participant=Participant(phone="+79000000003", nickname="PLAYER3")))
    db.commit()


def test_batch_promotes_survivor_and_removes_empty_team(site):
    client, db, actor, calls = site
    actor[0] = 2
    assert remove(client, [6, 4, 3]).json() == {"deleted": 3}
    assert calls[0]["players"][-1] == {"participant_id": 16, "user_id": None}
    assert db.get(Team, 2) is None
    assert db.get(Membership, 15).slot == 1
    assert db.get(Participant, 15).nickname == "player5"
    assert db.get(Account, 2).role == "admin"
    assert len(db.scalars(select(AuditLog).where(AuditLog.action == "account.delete")).all()) == 3


@pytest.mark.parametrize("ids,expected", [
    ([], 422), ([3, 3], 422), ([0], 422), ([True], 422), (["3"], 422),
    (list(range(1, 27)), 422), ([3, 1], 409), ([3, 2], 409), ([3, 999], 409),
])
def test_bad_batch_has_no_side_effects(site, ids, expected):
    client, db, actor, calls = site
    assert remove(client, ids).status_code == expected
    assert db.get(Account, 3).status == "active" and not calls


def test_permissions_and_confirmation(site):
    client, db, actor, calls = site
    assert remove(client, [3, 4], 1).status_code == 422
    actor[0] = 4
    assert remove(client, [3]).status_code == 403
    actor[0] = 1
    client.headers.pop("X-Requested-With")
    assert remove(client, [3]).status_code == 403
    assert not calls


def test_conflicting_game_user_keeps_whole_batch(site, monkeypatch):
    client, db, _, _ = site
    monkeypatch.setattr(ctfd, "call", lambda *a, **k: (409, {}))
    assert remove(client, [3, 4]).status_code == 409
    assert db.get(Account, 3).status == db.get(Account, 4).status == "active"
    assert db.get(Membership, 13).slot == 1
    assert db.scalar(select(UserSession)) is not None


def test_lost_response_safe_retry(site, monkeypatch):
    client, db, _, calls = site
    original = ctfd.call

    def timeout(*args, **kwargs):
        if not kwargs["json"]["check"]:
            raise ctfd.CtfdUnavailable("timeout")
        return original(*args, **kwargs)

    monkeypatch.setattr(ctfd, "call", timeout)
    assert remove(client, [3, 4]).status_code == 503
    assert db.get(Account, 3).status == db.get(Account, 4).status == "deleting"
    assert db.scalar(select(UserSession)) is None
    assert db.get(Membership, 13).slot == 1
    assert client.post("/api/admin/accounts/3/block", json={"blocked": False}).status_code == 409
    assert client.post("/api/admin/accounts/3/sync").status_code == 409
    assert client.get("/api/admin/participants?status=deleting").json()["total"] == 2
    monkeypatch.setattr(ctfd, "call", original)
    assert remove(client, [3, 4]).json() == {"deleted": 2}
    assert db.get(Membership, 15).slot == 1
    assert remove(client, [3, 4]).status_code == 409
    assert len(calls) == 3


def test_member_can_exit_and_rejoin_without_losing_account(site):
    client, db, actor, _ = site
    actor[0] = 4
    assert client.post("/api/team/leave", json={"team_id": 2}).status_code == 409
    assert client.post("/api/team/leave", json={"team_id": 1}).status_code == 200
    assert client.get("/api/team").json() is None
    assert db.get(Account, 4).participant.ctfd.ctfd_user_id == 24
    assert client.post("/api/team/join", json={"token": "a"*32}).status_code == 200
    assert db.get(Membership, 14).slot == 2


def test_captain_exit_uses_join_time_then_disbands_last_member(site):
    client, db, actor, _ = site
    actor[0] = 3
    db.get(Membership, 15).joined_at = utcnow() - timedelta(days=2)
    db.commit()
    assert client.post("/api/team/leave", json={"team_id": 1}).status_code == 200
    assert db.get(Membership, 15).slot == 1
    assert db.get(Team, 1).invite != "a"*32
    actor[0] = 6
    assert client.post("/api/team/leave", json={"team_id": 2}).status_code == 200
    assert db.get(Team, 2) is None
    assert db.get(Account, 6).role == "participant"
    assert client.post("/api/team", json={"name": "Other"}).status_code == 200


def test_only_captain_can_kick_own_teammates_and_invite_rotates(site):
    client, db, actor, _ = site

    def kick(pid):
        return client.post("/api/team/kick", json={"team_id": 1, "participant_id": pid})

    actor[0] = 4
    assert kick(15).status_code == 403
    actor[0] = 3
    assert kick(13).status_code == 409
    assert kick(16).status_code == 409
    result = kick(14).json()
    assert [m["participant_id"] for m in result["members"]] == [13, 15]
    assert len(result["invite"]) == 32 and result["invite"] != "a"*32
    assert kick(14).status_code == 409
    actor[0] = 4
    assert client.get("/api/team").json() is None
    assert client.post("/api/team/join", json={"token": "a"*32}).status_code == 404
    assert client.post("/api/team/join", json={"token": result["invite"]}).status_code == 200
    assert client.get("/api/team").json()["invite"] is None
    assert db.get(Account, 4).status == "active"


@pytest.mark.parametrize("start,end,locked", [
    (None, None, False), (60, 120, False), (0, 60, True), (-60, 60, True),
    (None, 60, False), (None, 0, True), (-120, -60, True),
])
def test_server_enforces_roster_boundary(site, monkeypatch, start, end, locked):
    from app import competition
    client, db, actor, _ = site
    now = utcnow()
    monkeypatch.setattr(competition, "utcnow", lambda: now)
    when = lambda seconds: (now + timedelta(seconds=seconds)).isoformat() if seconds is not None else None
    event = client.put("/api/admin/schedule", json={
        "start": when(start), "end": when(end), "version": 0, "tasks_visible": False,
    }).json()
    assert event["teams_locked"] is locked
    actor[0] = 3
    assert bool(client.get("/api/team").json()["invite"]) != locked
    if not locked:
        assert client.post("/api/team/leave", json={"team_id": 1}).status_code == 200
        return
    for route, data in [
        ("", {"name": "New"}), ("/leave", {"team_id": 1}), ("/rotate", {}),
        ("/join", {"token": "a"*32}), ("/kick", {"team_id": 1, "participant_id": 14}),
    ]:
        res = client.post("/api/team"+route, json=data)
        assert res.status_code == 409 and res.json()["detail"]["code"] == "teams_locked"
    assert db.get(Membership, 13).slot == 1 and db.get(Membership, 14).slot == 2


def test_hide_tasks_protects_files_hints_answers_and_direct_urls(site, monkeypatch):
    client, db, actor, calls = site
    url = "/api/admin/schedule"
    data = {"start": None, "end": None, "tasks_visible": False, "version": 0}
    assert client.put(url, json=data).status_code == 200
    assert client.put(url, json=data).status_code == 409
    actor[0] = 3
    assert client.put(url, json={**data, "tasks_visible": True, "version": 1}).status_code == 403
    for response in [
        client.get("/api/tasks"), client.get("/api/tasks/1"), client.get("/api/tasks/1/files/0"),
        client.post("/api/tasks/1/attempt", json={"flag": "example"}),
        client.post("/api/tasks/1/hints/1/unlock"),
    ]:
        assert response.status_code == 403 and response.json()["detail"]["code"] == "tasks_hidden"
    assert calls == []
    event = client.get("/api/competition").json()
    assert not event["tasks_visible"] and not event["teams_locked"]
    assert event["registration_end"] == "2027-02-13T00:00:00+03:00"
    assert event["task_start"] == "2027-02-13T00:00:00+03:00"
    assert event["start"] is None
    actor[0] = 1
    assert client.put(url, json={**data, "tasks_visible": True, "version": 1}).json()["tasks_visible"]
    actor[0] = 3
    monkeypatch.setattr(ctfd, "call", lambda *a, **k: (200, {"success":True, "data":[], "tasks":[], "solves":[]}))
    assert client.get("/api/tasks").status_code == 200


def test_task_countdown_uses_scheduled_start_independently_of_registration(site, monkeypatch):
    from app import competition
    from datetime import datetime

    client, db, actor, _ = site
    monkeypatch.setattr(competition, "utcnow", lambda: datetime.fromisoformat("2027-02-13T08:00:00+03:00"))
    data = {"start": "2027-02-13T10:00:00+03:00", "end": "2027-02-13T18:00:00+03:00",
            "tasks_visible": False, "version": 0}
    assert client.put("/api/admin/schedule", json=data).status_code == 200
    actor[0] = 3
    public = client.get("/api/competition").json()
    cabinet = client.get("/api/me").json()["competition"]
    for event in (public, cabinet):
        assert event["phase"] == "before"
        assert event["task_start"] == event["start"] == "2027-02-13T07:00:00+00:00"
        assert event["registration_end"] == "2027-02-13T00:00:00+03:00"
        assert not event["tasks_visible"] and not event["teams_locked"]
