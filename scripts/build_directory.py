"""Build the offline directory from HFLabs city.csv and Geofabrik russia-latest.osm.pbf.

Usage: python build_directory.py city.csv filtered-places.osm.pbf education.json.gz
Requires osmium and shapely. OSM data © OpenStreetMap contributors (ODbL).
"""
import csv
import gzip
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

import osmium
from shapely import from_wkb
from shapely.geometry import Point
from shapely.strtree import STRtree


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
    polygons = []
    polygon_places = []
    pending = []
    factory = osmium.geom.WKBFactory()
    source = osmium.FileProcessor(map_path).with_locations().with_areas()
    for item in source:
        tags = item.tags
        if item.is_area() and (tags.get("place") in {"city", "town", "village"} or tags.get("admin_level") == "8"):
            place = tags.get("name:ru") or tags.get("name") or ""
            candidates = locations.get(key(place), set())
            if len(candidates) == 1:
                try:
                    polygon = from_wkb(factory.create_multipolygon(item))
                    if polygon.is_valid and not polygon.is_empty:
                        polygons.append(polygon)
                        polygon_places.append(next(iter(candidates)))
                except (RuntimeError, ValueError):
                    pass
            continue
        kind = tags.get("amenity")
        name = " ".join((tags.get("name:ru") or tags.get("name") or "").split())
        if kind not in {"college", "school"} or not 3 <= len(name) <= 200:
            continue
        city = (tags.get("addr:city") or tags.get("addr:place") or "").strip()
        city = re.sub(r"^(город\s+|г\.\s*)", "", city, flags=re.I)
        if len(city) > 100:
            continue
        candidates = locations.get(key(city), set())
        region = regions.get(key(tags.get("addr:region", "")))
        if region and city:
            matches = [place for area, place in candidates if area == region]
            city = matches[0] if matches else city
        elif len(candidates) == 1:
            region, city = next(iter(candidates))
        else:
            if item.is_node() and item.location.valid():
                pending.append((Point(item.location.lon, item.location.lat), name, kind))
            elif item.is_area():
                try:
                    shape = from_wkb(factory.create_multipolygon(item))
                    if not shape.is_empty:
                        pending.append((shape.representative_point(), name, kind))
                except (RuntimeError, ValueError):
                    pass
            continue
        directory[region].setdefault(city, {}).setdefault(kind, set()).add(name)
    tree = STRtree(polygons)
    for point, name, kind in pending:
        matches = tree.query(point, predicate="within")
        if len(matches):
            nearest_boundary = min(matches, key=lambda idx: polygons[idx].area)
            region, city = polygon_places[nearest_boundary]
            directory[region][city].setdefault(kind, set()).add(name)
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
