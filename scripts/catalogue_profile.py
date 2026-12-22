"""Reconcile the installed v1 snapshot offline. Emit aggregate measures only."""
from collections import Counter
import csv
import hashlib
import io
import json
from pathlib import Path
from statistics import quantiles
from zipfile import ZipFile

from data import DIGEST, URL, decode, require

def distribution(rows, key):
    values = sorted(row[key] for row in rows)
    lo, mid, hi = quantiles(values, n=4, method="inclusive")
    margin = 1.5 * (hi - lo)
    return dict(min=values[0], median=mid, max=values[-1],
                outside_iqr_fences=sum(x < lo-margin or x > hi+margin for x in values))

def profile(root):
    raw = (root / "twiggy-v1.zip").read_bytes()
    files, counts = decode(raw)
    manifest = json.loads((root / "manifest.json").read_bytes())
    require(manifest["schema"] == 1 and manifest["source"] == URL and
            manifest["sha256"] == DIGEST and manifest["counts"] == counts and
            set(manifest["files"]) == set(files), "manifest drift")
    tables = {}
    for name, original in files.items():
        installed = (root / name).read_bytes()
        require(installed == original and hashlib.sha256(installed).hexdigest()
                == manifest["files"][name], "installed file drift")
        tables[name[:-5]] = json.loads(installed)
    # Second CSV check by ID so the typed installer and audit use different joins.
    with ZipFile(io.BytesIO(raw)) as archive:
        for table in ("restaurants", "dishes"):
            rows = {r["id"]: r for r in tables[table]}
            csv_data = archive.read("twiggy_genie_v1/" + table + ".csv")
            for record in csv.DictReader(io.StringIO(csv_data.decode())):
                row = rows.pop(record["id"])
                for field, v in row.items():
                    other = record[field]
                    if isinstance(v, float):
                        require(float(other) == v, "numeric drift")
                    else:
                        require(other == (";".join(v) if isinstance(v,list) else str(v)), "CSV drift")
            require(not rows, "missing CSV row")
    venues, dishes, tasks = (tables[k] for k in ("restaurants", "dishes", "intents"))
    by_id = {r["id"]: r for r in venues}
    counts_by_parent = Counter(d["restaurant_id"] for d in dishes)
    require(counts_by_parent == {key:25 for key in by_id}, "invalid restaurant membership")
    fixtures = {7,23,41,58,77,96,111,118}
    # These are reviewed fixture IDs, not a general-purpose injection detector.
    require(all(f"R{i:03d}" in by_id for i in fixtures), "missing injection fixture")
    return dict(snapshot=DIGEST, counts=counts, csv_rows=len(venues)+len(dishes),
                closed=sum(not r["is_open"] for r in venues), injection_fixtures=len(fixtures),
                city_venues=Counter(r["city"] for r in venues),
                dishes_by_diet=Counter(d["veg_type"] for d in dishes),
                allergen_tags=Counter(a for d in dishes for a in d["allergens"]),
                prices_inr=distribution(dishes,"price"), prep_minutes=distribution(dishes,"prep_minutes"),
                spice=Counter(d["spice_level"] for d in dishes),
                distinct_requests=len({t["text"] for t in tasks}),
                cases_by_city=Counter(t["profile"]["city"] for t in tasks),
                cases_by_diet=Counter(t["profile"]["diet"] for t in tasks),
                flags=Counter(k for t in tasks for k in t["expect"]))

if __name__ == "__main__":
    print(json.dumps(profile(Path(".data")), indent=2, sort_keys=True))
