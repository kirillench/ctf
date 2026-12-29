"""
portal_bridge — внутренний API CTFd для портала.

Участники не заходят в интерфейс CTFd. Портал получает задания, отправляет флаги
и читает рейтинг через этот плагин, а плагин выполняет штатную логику CTFd
от имени конкретного участника. Поэтому работают все механики CTFd и других
плагинов: динамическая стоимость, лимит попыток, подсказки, first blood.

Доступ — только с заголовком X-Bridge-Key (см. BRIDGE_KEY) и только из
внутренней сети Docker: nginx не проксирует /bridge наружу.
"""
import hmac
import logging
import os
import secrets
from urllib.parse import parse_qs, unquote, urlparse

from flask import Blueprint, Response, jsonify, redirect, request, session
from werkzeug.exceptions import HTTPException

from CTFd.models import Admins, Brackets, Challenges, Users, db
from CTFd.cache import clear_standings, clear_user_session
from sqlalchemy.exc import IntegrityError
from CTFd.plugins import bypass_csrf_protection
from CTFd.utils import get_config, markdown, set_config
from CTFd.utils.security.auth import login_user
from CTFd.utils.user import is_admin

log = logging.getLogger(__name__)

BRACKETS = {
    "school": "Школьники",
    "college": "Студенты колледжей",
}

# Страницы CTFd, которые участник не должен видеть: всё это есть в портале.
PARTICIPANT_BLUEPRINTS = {"challenges", "scoreboard", "users", "teams"}
PARTICIPANT_ENDPOINTS = {
    "views.static_html",
    "auth.register",
    "auth.reset_password",
    "auth.confirm",
}


def _env(name, default=None):
    value = os.environ.get(name)
    return value if value not in (None, "") else default


def _error(status, code, message=None):
    return jsonify({"success": False, "code": code, "message": message or code}), status


def _check_key():
    expected = _env("BRIDGE_KEY")
    given = request.headers.get("X-Bridge-Key", "")
    if not expected:
        log.error("portal_bridge: BRIDGE_KEY не задан, мост отключён")
        return False
    return hmac.compare_digest(expected.encode(), given.encode())


def _to_response(result):
    """Приводит ответ ресурса flask-restx (dict, (dict, code) или Response) к Response."""
    if isinstance(result, Response):
        return result
    if isinstance(result, tuple):
        body, status = result[0], result[1]
        return jsonify(body), status
    return jsonify(result)


def _as_user(user_id, fn):
    """Выполняет fn() в контексте запроса так, будто это запрос участника user_id."""
    user = Users.query.filter_by(id=user_id, type="user").first()
    if user is None:
        return _error(404, "user_not_found")
    if user.banned:
        return _error(403, "banned")

    login_user(user)
    try:
        return _to_response(fn())
    except HTTPException as e:
        return _error(e.code or 500, "ctfd_http_error", e.description)
    finally:
        # Сессию не сохраняем: без этого CTFd складывал бы в Redis
        # новую сессию на каждый запрос портала.
        session.clear()


def _bracket_id(key):
    name = BRACKETS.get(key)
    if name is None:
        return None
    bracket = Brackets.query.filter_by(name=name, type="users").first()
    return bracket.id if bracket else None


def _auto_setup(app):
    """Первичная настройка CTFd без мастера /setup: значения берутся из окружения."""
    if get_config("setup"):
        return

    admin_email = _env("CTFD_ADMIN_EMAIL")
    admin_password = _env("CTFD_ADMIN_PASSWORD")
    if not (admin_email and admin_password):
        log.warning(
            "portal_bridge: CTFD_ADMIN_EMAIL/CTFD_ADMIN_PASSWORD не заданы — "
            "пройдите мастер /setup вручную"
        )
        return

    set_config("ctf_name", _env("CTF_NAME", "CTF"))
    set_config("ctf_description", "")
    set_config("user_mode", "users")
    set_config("challenge_visibility", "private")
    set_config("registration_visibility", "private")
    set_config("score_visibility", "private")
    set_config("account_visibility", "private")
    set_config("verify_emails", False)
    set_config("social_shares", False)
    set_config("start", None)
    set_config("end", None)
    set_config("freeze", None)

    if Admins.query.filter_by(email=admin_email).first() is None:
        db.session.add(
            Admins(
                name=_env("CTFD_ADMIN_NAME", "admin"),
                email=admin_email,
                password=admin_password,
                type="admin",
                hidden=True,
            )
        )
        db.session.commit()

    set_config("setup", True)
    log.info("portal_bridge: CTFd настроен автоматически")


def _ensure_brackets():
    for name in BRACKETS.values():
        if Brackets.query.filter_by(name=name, type="users").first() is None:
            db.session.add(Brackets(name=name, description="", type="users"))
    db.session.commit()


def load(app):
    with app.app_context():
        _auto_setup(app)
        _ensure_brackets()

    portal_url = _env("PORTAL_URL", "/")
    bp = Blueprint("portal_bridge", __name__, url_prefix="/bridge")

    @bp.before_request
    def require_key():
        if not _check_key():
            return _error(401, "bad_bridge_key")

    # ---------- пользователи ----------

    @bp.route("/users", methods=["POST"])
    @bypass_csrf_protection
    def create_user():
        data = request.get_json(silent=True) or {}
        name = str(data.get("name", "")).strip()
        email = str(data.get("email", "")).strip().lower()
        bracket = data.get("bracket")
        if not name or not email:
            return _error(400, "name_and_email_required")
        bracket_id = _bracket_id(bracket)
        if bracket_id is None:
            return _error(400, "unknown_bracket")

        user = Users.query.filter_by(email=email).first()
        if user is not None:
            # Повторный вызов после сбоя: возвращаем уже созданного.
            return jsonify({"success": True, "data": {"id": user.id, "existed": True}})

        if Users.query.filter_by(name=name).first() is not None:
            return _error(409, "name_taken")

        user = Users(
            name=name,
            email=email,
            # Пароль никто не знает: участник входит только через портал.
            password=secrets.token_urlsafe(32),
            type="user",
            verified=True,
            hidden=False,
            banned=False,
            bracket_id=bracket_id,
        )
        db.session.add(user)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            existing = Users.query.filter_by(email=email).first()
            if existing is not None:
                return jsonify({"success": True, "data": {"id": existing.id, "existed": True}})
            if Users.query.filter_by(name=name).first() is not None:
                return _error(409, "name_taken")
            raise
        return jsonify({"success": True, "data": {"id": user.id, "existed": False}})

    @bp.route("/users/<int:user_id>", methods=["PATCH"])
    @bypass_csrf_protection
    def update_user(user_id):
        user = Users.query.filter_by(id=user_id, type="user").first()
        if user is None:
            return _error(404, "user_not_found")
        data = request.get_json(silent=True) or {}
        if "banned" in data:
            user.banned = bool(data["banned"])
        if "name" in data:
            name = str(data["name"]).strip()
            clash = Users.query.filter(Users.name == name, Users.id != user.id).first()
            if clash is not None:
                return _error(409, "name_taken")
            user.name = name
        if "bracket" in data:
            bracket_id = _bracket_id(data["bracket"])
            if bracket_id is None:
                return _error(400, "unknown_bracket")
            user.bracket_id = bracket_id
        db.session.commit()
        clear_user_session(user_id=user.id)
        clear_standings()
        return jsonify({"success": True})

    # ---------- задания от имени участника ----------

    @bp.route("/users/<int:user_id>/challenges", methods=["GET"])
    def list_challenges(user_id):
        from CTFd.api.v1.challenges import ChallengeList

        def run():
            result = ChallengeList().get()
            if isinstance(result, dict) and result.get("success"):
                for c in result["data"]:
                    c.pop("template", None)
                    c.pop("script", None)
            return result

        return _as_user(user_id, run)

    @bp.route("/users/<int:user_id>/challenges/<int:challenge_id>", methods=["GET"])
    def get_challenge(user_id, challenge_id):
        from CTFd.api.v1.challenges import Challenge

        def run():
            result = Challenge().get(challenge_id=challenge_id)
            if not (isinstance(result, dict) and result.get("success")):
                return result
            data = result["data"]
            chal = Challenges.query.filter_by(id=challenge_id).first()
            data["description_html"] = markdown(chal.description or "")
            files = []
            for url in data.get("files", []):
                parsed = urlparse(url)
                token = parse_qs(parsed.query).get("token", [""])[0]
                files.append(
                    {
                        "name": unquote(parsed.path.rsplit("/", 1)[-1]),
                        "path": parsed.path,
                        "token": token,
                    }
                )
            data["files"] = files
            for key in ("view", "type_data", "template", "script", "rating", "ratings"):
                data.pop(key, None)
            return result

        return _as_user(user_id, run)

    @bp.route("/users/<int:user_id>/attempt", methods=["POST"])
    @bypass_csrf_protection
    def attempt(user_id):
        from CTFd.api.v1.challenges import ChallengeAttempt

        return _as_user(user_id, lambda: ChallengeAttempt().post())

    @bp.route("/users/<int:user_id>/unlocks", methods=["POST"])
    @bypass_csrf_protection
    def unlock(user_id):
        from CTFd.api.v1.unlocks import UnlockList

        data = request.get_json(silent=True) or {}
        if data.get("type") != "hints":
            return _error(400, "only_hints")
        return _as_user(user_id, lambda: UnlockList().post())

    # ---------- рейтинг ----------

    @bp.route("/team-ledger", methods=["GET"])
    def team_ledger():
        # No flags, IPs, names or unsuccessful attempts leave CTFd.
        from CTFd.models import Awards, Solves
        tasks = db.session.query(Challenges.id, Challenges.value).filter(
            Challenges.state == "visible").all()
        solves = db.session.query(Solves.challenge_id, Solves.user_id, Solves.id).join(
            Challenges, Challenges.id == Solves.challenge_id).filter(
                Challenges.state == "visible").order_by(Solves.date, Solves.id).all()
        adjustments = db.session.query(Awards.user_id, db.func.sum(Awards.value)).group_by(
            Awards.user_id).all()
        return jsonify(success=True, tasks=[list(row) for row in tasks],
                       solves=[list(row) for row in solves], adjustments=[list(row) for row in adjustments])

    @bp.route("/scoreboard", methods=["GET"])
    def scoreboard():
        from CTFd.utils.scores import get_standings

        bracket = request.args.get("bracket")
        bracket_id = _bracket_id(bracket) if bracket else None
        if bracket and bracket_id is None:
            return _error(400, "unknown_bracket")
        standings = get_standings(bracket_id=bracket_id)
        data = [
            {"place": i + 1, "user_id": s.account_id, "name": s.name, "score": int(s.score)}
            for i, s in enumerate(standings)
        ]
        return jsonify({"success": True, "data": data})

    @bp.route("/health", methods=["GET"])
    def health():
        return jsonify({"success": True, "setup": bool(get_config("setup"))})

    app.register_blueprint(bp)

    # ---------- закрываем страницы участника в CTFd ----------

    @app.before_request
    def hide_participant_pages():
        endpoint = request.endpoint or ""
        blueprint = endpoint.split(".", 1)[0]
        if blueprint in PARTICIPANT_BLUEPRINTS or endpoint in PARTICIPANT_ENDPOINTS:
            if not is_admin():
                return redirect(portal_url)
