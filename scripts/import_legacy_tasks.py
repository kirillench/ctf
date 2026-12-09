"""Validate the archive locally or import ready tasks inside the CTFd container."""
import argparse
import hashlib
import json
from pathlib import Path


def archive_path(root: Path, folder: Path, name: str) -> Path:
    path = (folder / name).resolve()
    if not path.is_relative_to(folder.resolve()) or not path.is_relative_to(root.resolve()):
        raise ValueError(f"Path outside task folder: {name}")
    if not path.is_file():
        raise ValueError(f"Missing task file: {path}")
    return path


def load_catalog(root: Path) -> list[dict]:
    source = json.loads((root / "SOURCE.json").read_text(encoding="utf-8"))
    for original, digest in source["files"].items():
        relative = original.removeprefix("categories/")
        path = archive_path(root, root, relative)
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Original file changed: {relative}")
    tasks = []
    ids = set()
    for manifest in sorted(root.glob("*/*/task.json")):
        task = json.loads(manifest.read_text(encoding="utf-8"))
        if task["id"] in ids:
            raise ValueError(f"Duplicate task id: {task['id']}")
        ids.add(task["id"])
        if task["status"] not in {"ready", "incomplete"}:
            raise ValueError(f"Unknown task status: {manifest}")
        task["description_text"] = archive_path(root, manifest.parent, task["description"]).read_text(encoding="utf-8")
        task["attachments"] = [archive_path(root, manifest.parent, name) for name in task["files"]]
        if any(not path.is_relative_to((manifest.parent / "give").resolve()) for path in task["attachments"]):
            raise ValueError(f"Attachment outside give folder: {manifest}")
        if len({f.name for f in task["attachments"]}) != len(task["attachments"]):
            raise ValueError(f"Duplicate attachment name: {manifest}")
        if task["status"] == "ready" and (not task["flags"] or not task["description_text"].strip()):
            raise ValueError(f"Ready task has no answer or description: {manifest}")
        if any(flag in task["description_text"] for flag in task["flags"]):
            raise ValueError(f"Answer exposed in description: {manifest}")
        tasks.append(task)
    if not tasks:
        raise ValueError("Archive contains no task manifests")
    return tasks


def import_tasks(tasks: list[dict], publish: bool) -> None:
    # CTFd is available only in the container. --check needs only the Python standard library.
    from CTFd import create_app
    from CTFd.cache import clear_challenges
    from CTFd.models import ChallengeFiles, Challenges, Flags, db
    from CTFd.utils.uploads import get_uploader
    from sqlalchemy import text
    from werkzeug.datastructures import FileStorage

    app = create_app()
    with app.app_context():
        # PostgreSQL transaction lock covers creation, uploads and commit for each task.
        for task in tasks:
            if task["status"] != "ready":
                continue
            marker = f"CyberQuest-2026 / {task['id']}"
            try:
                db.session.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": marker})
                existing = Challenges.query.filter_by(attribution=marker).first()
                if existing:
                    if publish:
                        existing.state = "visible"
                    db.session.commit()
                    print(f"Exists: {task['name']}")
                    continue
                challenge = Challenges(
                    name=task["name"], category=task["category"],
                    description=task["description_text"], attribution=marker,
                    value=task["value"], type="standard", state="hidden", max_attempts=0,
                )
                db.session.add(challenge)
                db.session.flush()
                for answer in task["flags"]:
                    db.session.add(Flags(challenge_id=challenge.id, type="static", content=answer, data=""))
                parent = "legacy_" + hashlib.sha256(task["id"].encode()).hexdigest()[:20]
                for path in task["attachments"]:
                    with path.open("rb") as stream:
                        file = FileStorage(stream=stream, filename=path.name)
                        location = get_uploader().upload(file_obj=file, filename=path.name, path=parent)
                    db.session.add(ChallengeFiles(
                        challenge_id=challenge.id, type="challenge", location=location,
                        sha1sum=hashlib.sha1(path.read_bytes()).hexdigest(),
                    ))
                if publish:
                    challenge.state = "visible"
                db.session.commit()
                print(f"Imported: {task['name']}")
            except Exception:
                db.session.rollback()
                raise
        clear_challenges()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--check", action="store_true", help="Validate without connecting to CTFd")
    parser.add_argument("--publish", action="store_true", help="Make imported ready tasks visible")
    args = parser.parse_args()
    tasks = load_catalog(args.root.resolve())
    ready = sum(task["status"] == "ready" for task in tasks)
    print(f"Archive: {len(tasks)} tasks, {ready} ready, {len(tasks) - ready} incomplete")
    if not args.check:
        import_tasks(tasks, args.publish)


if __name__ == "__main__":
    main()
