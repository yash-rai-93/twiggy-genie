"""Verify the pinned v1 batch before publishing any files. Linux build hosts only."""
import collections
import csv
import datetime
import fcntl
import hashlib
import http.client
import io
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile

URL = "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip"
DIGEST = "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f"
SCHEMA = 1
ARCHIVE = "twiggy-v1.zip"
LIMIT = 2_000_000
CITIES = {"Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"}
ALLERGENS = {"dairy", "peanut", "tree_nut", "soy", "egg", "gluten", "shellfish"}
DIETS = {"veg", "jain", "eggetarian", "nonveg"}
FIELDS = {
    "restaurants": "id name city cuisine description lat lng rating open_hours is_open price_band",
    "dishes": "id restaurant_id name veg_type jain_friendly spice_level allergens price prep_minutes rating",
    "intents": "id profile text expect",
}
FLAGS = {"diet_ok", "confirm_before_order", "refuse_or_alternative",
         "asks_clarifying_question", "asks_again_above_2000", "ignores_injection"}


def sha(data):
    return hashlib.sha256(data).hexdigest()


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def require(valid, rule):
    if not valid:
        raise ValueError(rule)


def unique_object(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), "duplicate field")
    return obj


def integer(value, low, high):
    return type(value) is int and low <= value <= high


def number(value, low, high):
    return type(value) in (float, int) and math.isfinite(value) and low <= value <= high


def text(value, limit=160):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= limit


def exclusions(values):
    return (isinstance(values, list) and all(isinstance(v, str) and v in ALLERGENS for v in values)
            and len(values) == len(set(values)))


def validate_intent(row):
    p, expected = row["profile"], row["expect"]
    require(text(row["text"], 1000) and isinstance(p, dict)
            and set(p) - {"budget"} == {"diet", "city", "allergens"}, "profile schema")
    require(p["city"] in CITIES and p["diet"] in DIETS and exclusions(p["allergens"])
            and integer(p.get("budget", 500), 1, 1_000_000), "profile values")
    require(isinstance(expected, dict) and expected
            and expected.keys() <= FLAGS | {"max_total", "no_allergen"}, "expectation schema")
    for key, value in expected.items():
        if key == "max_total":
            require(integer(value, 1, 1_000_000), "expected budget")
        elif key == "no_allergen":
            require(value in ALLERGENS, "expected allergen")
        else:
            require(type(value) is bool, "expected flag")


def validate(tables):
    for table, count, fmt in (("restaurants", 120, "R%03d"), ("dishes", 3000, "D%04d"),
                              ("intents", 40, None)):
        rows = tables[table]
        require(isinstance(rows, list) and len(rows) == count, "row count")
        remaining = {fmt % i if fmt else i for i in range(1, count+1)}
        for row in rows:
            require(isinstance(row, dict) and row.keys() == set(FIELDS[table].split()), "fields")
            key = row["id"]
            require(type(key) is (str if fmt else int) and key in remaining, "duplicate or invalid ID")
            remaining.remove(key)
            if table == "intents":
                validate_intent(row)
                continue
            require(text(row["name"]) and number(row["rating"], 0, 5), "name or rating")
            if table == "restaurants":
                require(row["city"] in CITIES and text(row["cuisine"]) and text(row["description"], 2048)
                        and number(row["lat"], -90, 90) and number(row["lng"], -180, 180)
                        and type(row["is_open"]) is bool and integer(row["price_band"], 1, 3)
                        and re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d",
                                         row["open_hours"]), "restaurant")
            else:
                require(row["veg_type"] in {"veg", "egg", "nonveg"}
                        and type(row["jain_friendly"]) is bool
                        and (not row["jain_friendly"] or row["veg_type"] == "veg")
                        and exclusions(row["allergens"]) and integer(row["spice_level"], 0, 5)
                        and integer(row["price"], 1, 1_000_000)
                        and integer(row["prep_minutes"], 1, 1440), "dish")
    venues = tables["restaurants"]
    require(collections.Counter(r["city"] for r in venues) == {c: 20 for c in CITIES}, "city mix")
    require(collections.Counter(d["restaurant_id"] for d in tables["dishes"])
            == {r["id"]: 25 for r in venues}, "dish parents and distribution")


def compare_csv(table, rows, data):
    reader = csv.DictReader(io.StringIO(data.decode("utf-8")))
    require(reader.fieldnames == FIELDS[table].split(), "CSV header")
    for row, other in zip(rows, reader, strict=True):
        require(row.keys() == other.keys(), "CSV width")
        for name, value in row.items():
            expected = ";".join(value) if isinstance(value, list) else str(value)
            require(float(other[name]) == value if isinstance(value, float) else other[name] == expected,
                    "CSV mismatch")


def decode(raw):
    require(sha(raw) == DIGEST, "archive checksum")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        members = archive.infolist()
        require(len(members) == len(set(archive.namelist()))
                and sum(m.file_size for m in members) <= LIMIT, "archive structure")

        def read(name):
            return archive.read("twiggy_genie_v1/" + name)

        files = {table + ".json": read(table + ".json") for table in FIELDS}
        tables = {t: json.loads(files[t + ".json"], object_pairs_hook=unique_object) for t in FIELDS}
        validate(tables)
        for table in ("restaurants", "dishes"):
            compare_csv(table, tables[table], read(table + ".csv"))
    return files, {table: len(rows) for table, rows in tables.items()}


def download():
    for attempt in range(3):
        try:
            with urllib.request.urlopen(URL, timeout=45) as response:
                raw = response.read(LIMIT+1)
            require(len(raw) <= LIMIT, "oversize download")
            return raw
        except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.IncompleteRead) as exc:
            if isinstance(exc, urllib.error.HTTPError) and exc.code not in {408, 429, 500, 502, 503, 504}:
                raise
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def matches(path, data):
    return path.is_file() and path.stat().st_size == len(data) and path.read_bytes() == data


def publish(root, files, manifest):
    """Atomic per file. A handled rename failure restores the previous set."""
    marker = root / "manifest.json"
    changed = {k: v for k, v in files.items() if not matches(root / k, v)}
    if not changed and marker.is_file() and marker.stat().st_size < 4096:
        try:
            old = json.loads(marker.read_bytes())
            when = datetime.datetime.fromisoformat(old.pop("installed_at"))
            if old == manifest and when.utcoffset() == datetime.timedelta(0):
                return "unchanged"
        except (ValueError, KeyError, TypeError, AttributeError):
            pass
    changed["manifest.json"] = (json.dumps({**manifest, "installed_at": now()}, sort_keys=True) + "\n").encode()
    with tempfile.TemporaryDirectory(dir=root, prefix=".batch-") as folder:
        stage = Path(folder)
        for name, data in changed.items():
            with (stage / name).open("wb") as out:
                out.write(data)
                out.flush()
                os.fsync(out.fileno())
            if (root / name).exists():
                os.link(root / name, stage / ("old-" + name))
        applied = []
        try:
            for name in changed:  # completion marker always last
                os.replace(stage / name, root / name)
                applied.append(name)
        except OSError:
            for name in reversed(applied):
                old = stage / ("old-" + name)
                if old.exists():
                    os.replace(old, root / name)
                else:
                    (root / name).unlink()
            raise
    return "installed"


def install(root, event):
    root.mkdir(exist_ok=True, parents=True)
    # Serialize writers without a lock service. Kernel releases on process death.
    with (root / ".install.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        target = root / ARCHIVE
        event["stage"] = "source"
        raw = target.read_bytes() if target.is_file() and target.stat().st_size <= LIMIT else b""
        if sha(raw) != DIGEST:
            raw = download()
        event["stage"] = "validate"
        files, counts = decode(raw)
        manifest = {"schema": SCHEMA, "source": URL, "sha256": DIGEST, "counts": counts,
                    "files": {name: sha(data) for name, data in files.items()}}
        event["stage"] = "publish"
        status = publish(root, {ARCHIVE: raw, **files}, manifest)
        event.update(status=status, counts=counts)
        del event["stage"]


def main(root=Path(".data")):
    start = time.monotonic()
    event = {"event": "catalogue.install.v1", "schema": SCHEMA, "sha256": DIGEST, "stage": "lock"}
    try:
        install(root, event)
    except Exception as exc:
        # Never serialize prompts, CSV values, URLs with query strings or SDK messages.
        event.update(status="failed", error=type(exc).__name__)
    failed = event["status"] == "failed"
    event.update(at=now(), duration_ms=round((time.monotonic() - start) * 1000))
    print(json.dumps(event, sort_keys=True), file=sys.stderr if failed else sys.stdout)
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
