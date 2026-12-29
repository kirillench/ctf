"""Aggregate server telemetry and short-lived participant presence."""
import asyncio
import logging
from collections import deque
from contextlib import asynccontextmanager, suppress
from functools import lru_cache
from pathlib import Path
from shutil import disk_usage
from threading import Lock
from time import monotonic, sleep, time

import httpx
import redis

from app import ctfd
from app.config import settings
from app.models import utcnow


def _cpu():
    with Path("/proc/stat").open() as source:
        ticks = [int(value) for value in source.readline().split()[1:9]]
    if len(ticks) < 5:
        raise ValueError("Incomplete CPU counters")
    return sum(ticks), ticks[3] + ticks[4]


def _cpu_percent():
    before = _cpu()
    sleep(0.25)
    return _usage(before, _cpu())


def _usage(before, after):
    if before is None or after is None:
        return None
    total, idle = before
    end, idle_end = after
    if end <= total:
        return None
    usage = 100 * (1 - (idle_end - idle) / (end - total))
    return round(min(100, max(0, usage)), 1)


def _memory():
    values = {}
    for line in Path("/proc/meminfo").read_text().splitlines():
        key, _, value = line.partition(":")
        if key in ("MemTotal", "MemAvailable"):
            values[key] = int(value.split()[0]) * 1024
    return {"total": values["MemTotal"], "available": values["MemAvailable"]}


def _disk():
    volume = disk_usage("/")
    return {"total": volume.total, "available": volume.free}


def _read(metric):
    try:
        return metric()
    except (OSError, ValueError, KeyError, IndexError):
        return None


@lru_cache(maxsize=1)
def _redis_client():
    return redis.Redis.from_url(settings.redis_url, socket_connect_timeout=1, socket_timeout=1)


def _redis_ready():
    try:
        return bool(_redis_client().ping())
    except redis.RedisError:
        return False


def _game_ready():
    try:
        status, body = ctfd.call("GET", "/bridge/health", timeout=httpx.Timeout(2, connect=1))
        return (status == 200 and isinstance(body, dict)
                and body.get("success") is True and body.get("setup") is True)
    except ctfd.CtfdUnavailable:
        return False


PRESENCE_KEY = "portal:active-participants"
WINDOW = 60
INTERVAL = 5
HISTORY = 900
_history = deque(maxlen=HISTORY // INTERVAL + 1)
_history_lock = Lock()


def mark_present(account_id: int) -> bool:
    try:
        with _redis_client().pipeline() as pipe:
            pipe.zadd(PRESENCE_KEY, {str(account_id): time()}, gt=True)
            pipe.expire(PRESENCE_KEY, WINDOW * 2)
            pipe.execute()
        return True
    except redis.RedisError:
        return False


def _online():
    try:
        with _redis_client().pipeline() as pipe:
            pipe.zremrangebyscore(PRESENCE_KEY, "-inf", time() - WINDOW)
            pipe.zcard(PRESENCE_KEY)
            return pipe.execute()[1]
    except redis.RedisError:
        return None


def _collect(previous):
    current = _read(_cpu)
    sample = {
        "cpu": _usage(previous, current) if previous else _read(_cpu_percent),
        "memory": _read(_memory),
        "disk": _read(_disk),
        "uptime": _read(lambda: int(float(Path("/proc/uptime").read_text().split()[0]))),
        "online": _online(),
        "sampled_at": utcnow().isoformat(),
    }
    with _history_lock:
        _history.append((time(), sample))
    return current


async def _run():
    previous = _read(_cpu)
    await asyncio.sleep(INTERVAL)
    while True:
        start = monotonic()
        try:
            previous = await asyncio.to_thread(_collect, previous)
        except Exception:
            logging.getLogger(__name__).exception("Server metrics unavailable")
        await asyncio.sleep(max(0.1, INTERVAL - (monotonic() - start)))


@asynccontextmanager
async def monitor(app):
    task = asyncio.create_task(_run())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


def _percent(space):
    if space and space["total"]:
        return round(100 * (1 - space["available"] / space["total"]), 1)
    return None


_lock = Lock()
_sample = None
_expires = 0.0


def snapshot():
    global _sample, _expires
    with _lock:
        now = time()
        with _history_lock:
            rows = [(stamp, data) for stamp, data in _history if stamp >= now - HISTORY]
        if not rows or rows[-1][0] < now - INTERVAL * 3:
            _collect(None)
            with _history_lock:
                rows.append(_history[-1])
        if _sample is None or monotonic() >= _expires:
            _sample = {
                "redis": _redis_ready(),
                "ctfd": _game_ready(),
            }
            _expires = monotonic() + 5
        history = [
            {"at": int(stamp * 1000), "online": row["online"], "cpu": row["cpu"],
             "memory": _percent(row["memory"]), "disk": _percent(row["disk"])}
            for stamp, row in rows
        ]
        return {**_sample, **rows[-1][1], "history": history}
