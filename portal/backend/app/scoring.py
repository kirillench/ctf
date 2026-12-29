"""One source of team and individual standings, built from accepted CTFd solves."""
from collections import defaultdict

from sqlalchemy import select

from app import ctfd
from app.models import Account, CtfdLink, Membership, Participant, PointRules, Team
from app.security import api_error


def rules(db):
    row = db.get(PointRules, 1)
    if row is None:
        return dict(multiplier=5, first=10, second=5, third=3)
    return {key: getattr(row, key) for key in ("multiplier", "first", "second", "third")}


def price(start: int, n: int) -> int:
    # First team gets full base value. The tenth and later get half (rounded up).
    return (start * (18 - min(9, max(0, n - 1))) + 17) // 18


def ledger():
    try:
        code, result = ctfd.call("GET", "/bridge/team-ledger")
    except ctfd.CtfdUnavailable:
        raise api_error(503, "offline", "Игровой сервер недоступен")
    if code != 200 or not result.get("success") or "solves" not in result:
        raise api_error(503, "ledger", "Результаты временно недоступны")
    return result


def standings(db):
    data = ledger()
    members = db.execute(select(Participant.id, Participant.nickname, CtfdLink.ctfd_user_id,
                                Team.id, Team.name)
        .select_from(Participant).join(Account).join(Membership)
        .join(Team, Team.id == Membership.team_id).outerjoin(CtfdLink)
        .where(Account.status == "active", Participant.profile_status == "ready")).all()
    return calculate(data, members, rules(db))


def calculate(data, members, settings):
    rates = [settings[k] for k in ("first", "second", "third")]
    players, teams, mapped = {}, {}, {}
    for pid, name, uid, team, title in members:
        players[pid] = dict(name=name, team=team, title=title, score=0, bonus=0, last=0)
        teams.setdefault(team, dict(name=title, score=0, bonus=0, last=0))
        if uid is not None:
            mapped[uid] = pid
    wins = defaultdict(dict)
    for order, (task, uid, _) in enumerate(data["solves"], 1):
        if uid in mapped:
            pid = mapped[uid]
            wins[task].setdefault(players[pid]["team"], (pid, order))
    tasks = {}
    for task, amount in data["tasks"]:
        start = max(0, amount or 0) * settings["multiplier"]
        base = price(start, len(wins[task]))
        podium = []
        tasks[task] = dict(value=base, initial=start, minimum=price(start, 10),
                           solves=len(wins[task]), podium=podium)
        for rank, (team, (pid, order)) in enumerate(wins[task].items(), 1):
            extra = (start * rates[rank-1] + 50) // 100 if rank <= 3 else 0
            if rank <= 3:
                podium.append(dict(place=rank, name=teams[team]["name"], solver=players[pid]["name"],
                                   bonus=extra, team=team))
            for row in (teams[team], players[pid]):
                row["score"] += base + extra
                row["bonus"] += extra
                row["last"] = max(row["last"], order)
    for uid, adjustment in data.get("adjustments", []):
        if uid in mapped:
            player = players[mapped[uid]]
            player["score"] += adjustment or 0
            teams[player["team"]]["score"] += adjustment or 0
    return dict(players=players, teams=teams, tasks=tasks, wins=wins, rates=rates)


def task_info(book, pid, task):
    row = book["tasks"].get(task)
    if not row:
        return {}
    team = book["players"].get(pid, {}).get("team")
    winner = book["wins"][task].get(team)
    podium = [{**{k: v for k, v in award.items() if k != "team"}, "mine": award["team"] == team}
              for award in row["podium"]]
    return {**row, "podium": podium, "solved": bool(winner),
            "solver": book["players"][winner[0]]["name"] if winner else None,
            "bonus": next((item["bonus"] for item in podium if item["mine"]), 0)}


def recent(book):
    results = []
    for task, row in book["tasks"].items():
        for award in row["podium"]:
            order = book["wins"][task][award["team"]][1]
            results.append((order, {"task": task, "place": award["place"], "name": award["name"],
                                    "solver": award["solver"], "bonus": award["bonus"]}))
    return [item for _, item in sorted(results, reverse=True)[:5]]


def board(book, mode, pid=None):
    team = book["players"].get(pid, {}).get("team")
    source = book["teams"] if mode == "teams" else book["players"]
    mine = team if mode == "teams" else pid
    ordered = sorted(source.items(), key=lambda pair: (-pair[1]["score"], pair[1]["last"], pair[0]))
    rows = []
    for key, entry in ordered:
        if mode == "members" and (team is None or entry["team"] != team):
            continue
        rows.append(dict(place=len(rows)+1, name=entry["name"], score=entry["score"],
                         bonus=entry["bonus"], team=entry.get("title"), me=key == mine))
    return rows
