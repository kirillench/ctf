"""Offline search of the bundled Russian locality and education directory."""
import gzip
import json
from functools import lru_cache
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, Query

from app.security import current_account

router = APIRouter(prefix="/api/directory", dependencies=[Depends(current_account)])


@lru_cache(maxsize=1)
def catalog():
    with gzip.open(Path(__file__).with_name("education.json.gz"), "rt", encoding="utf-8") as source:
        return json.load(source)


def institutions(region: str, city: str, kind: str) -> list[str]:
    return catalog().get(region, {}).get(city, {}).get(kind, [])


@router.get("/{field}")
def options(field: Literal["region", "city", "institution"], region: str = "", city: str = "",
            kind: Literal["", "school", "college"] = "", q: str = Query("", max_length=200)):
    if field == "region":
        choices = catalog()
    elif field == "city":
        choices = catalog().get(region, {})
    else:
        choices = institutions(region, city, kind)
    needle = q.strip().casefold().replace("ё", "е")
    return [s for s in choices if needle in s.casefold().replace("ё", "е")][:80]
