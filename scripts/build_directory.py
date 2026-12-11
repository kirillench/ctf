"""Build the offline directory from HFLabs city.csv and Geofabrik russia-latest.osm.pbf.

Usage: python build_directory.py city.csv russia.osm.pbf education.json.gz
Requires the osmium Python package. OSM data © OpenStreetMap contributors (ODbL).
"""
import csv
import gzip
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

import osmium


def key(text):
    return text.casefold().replace("ё", "е").strip()


def build(city_path, map_path):
    directory = defaultdict(dict)
    locations = defaultdict(set)
    regions = {}
    suffixes = {"обл": "область", "Аобл": "автономная область", "АО": "автономный округ", "край": "край"}
    with open(city_path, encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            name, kind = row["region"], row["region_type"]
            region = (f"{name} {suffixes[kind]}" if kind in suffixes else
                      f"Республика {name}" if kind == "Респ" else name)
            city = row["city"] or row["settlement"] or (name if kind == "г" else "")
            if city and region:
                regions[key(region)] = region
                directory[region].setdefault(city, {})
                locations[key(city)].add((region, city))
    source = osmium.FileProcessor(map_path).with_filter(osmium.filter.KeyFilter("amenity"))
    for item in source:
        tags = item.tags
        kind = tags.get("amenity")
        name = " ".join((tags.get("name:ru") or tags.get("name") or "").split())
        if kind not in {"college", "school"} or not 3 <= len(name) <= 200:
            continue
        city = (tags.get("addr:city") or tags.get("addr:place") or "").strip()
        city = re.sub(r"^(город\s+|г\.\s*)", "", city, flags=re.I)
        if not city or len(city) > 100:
            continue
        candidates = locations.get(key(city), set())
        region = regions.get(key(tags.get("addr:region", "")))
        if region:
            matches = [place for area, place in candidates if area == region]
            city = matches[0] if matches else city
        elif len(candidates) == 1:
            region, city = next(iter(candidates))
        else:
            continue
        directory[region].setdefault(city, {}).setdefault(kind, set()).add(name)
    return {r: {c: {k: sorted(names) for k, names in kinds.items()} for c, kinds in sorted(cities.items())}
            for r, cities in sorted(directory.items())}


if __name__ == "__main__":
    catalog = build(sys.argv[1], sys.argv[2])
    count = sum(len(names) for cities in catalog.values() for kinds in cities.values() for names in kinds.values())
    if not count:
        raise SystemExit("No institutions matched")
    payload = json.dumps(catalog, ensure_ascii=False, separators=(",", ":")).encode()
    Path(sys.argv[3]).write_bytes(gzip.compress(payload, mtime=0))
    print(len(catalog), "regions,", count, "institution entries")
