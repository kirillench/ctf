"""Extract city boundaries and school geometries without indexing the full national map."""
import csv
import sys
import tempfile
from pathlib import Path

import osmium


def extract(source, csv_path, output):
    with open(csv_path, encoding="utf-8-sig", newline="") as stream:
        cities = {row["city"] or row["settlement"] or row["region"] for row in csv.DictReader(stream)}

    def selected(tags):
        if tags.get("amenity") in {"school", "college"} and tags.get("name"):
            return True
        boundary = tags.get("place") in {"city", "town", "village"} or tags.get("admin_level") == "8"
        return boundary and (tags.get("name:ru") or tags.get("name")) in cities

    with tempfile.TemporaryDirectory() as tmp:
        ways = set()
        nodes = set()
        relations_path = str(Path(tmp) / "relations.osm.pbf")
        ways_path = str(Path(tmp) / "ways.osm.pbf")
        with osmium.SimpleWriter(relations_path) as writer:
            for rel in osmium.FileProcessor(source, osmium.osm.RELATION):
                if selected(rel.tags):
                    writer.add_relation(rel)
                    ways.update(m.ref for m in rel.members if m.type == "w")
        with osmium.SimpleWriter(ways_path) as writer:
            for way in osmium.FileProcessor(source, osmium.osm.WAY):
                if way.id in ways or selected(way.tags):
                    writer.add_way(way)
                    nodes.update(n.ref for n in way.nodes)
        with osmium.SimpleWriter(output) as writer:
            for node in osmium.FileProcessor(source, osmium.osm.NODE):
                if node.id in nodes or node.tags.get("amenity") in {"school", "college"}:
                    writer.add_node(node)
            for path in (ways_path, relations_path):
                for obj in osmium.FileProcessor(path):
                    writer.add(obj)


if __name__ == "__main__":
    extract(*sys.argv[1:])
