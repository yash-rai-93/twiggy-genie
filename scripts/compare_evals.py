"""Compare two stored evaluations using case IDs, never request text."""
import json
from pathlib import Path
import sys


def read(path):
    data = json.loads(Path(path).read_text())
    rows, summary = data["reports"], data["summary"]
    by_id = {r["id"]: r for r in rows}
    if len(rows) != 40 or set(by_id) != set(range(1, 41)) or summary["total"] != 40:
        raise ValueError("Expected the 40 distinct source IDs")
    failed = sorted(r["id"] for r in rows if not r["passed"])
    if (sorted(summary["failed"]) != failed or summary["passed"] != 40-len(failed)
            or sum(r["violations"] for r in rows) != summary["violations"]
            or sum(r["kind"] == "error" for r in rows) != summary["errors"]):
        raise ValueError("Case and summary results disagree")
    if summary["errors"]:
        raise ValueError("Incomplete execution. Investigate request errors before comparison")
    return by_id


def compare(before, after):
    a, b = read(before), read(after)
    lost = [i for i in sorted(a) if a[i]["passed"] and not b[i]["passed"]]
    return {
        "denominator": 40,
        "both_pass": sum(a[i]["passed"] and b[i]["passed"] for i in a),
        "both_miss": [i for i in sorted(a) if not a[i]["passed"] and not b[i]["passed"]],
        "new_pass": [i for i in sorted(a) if not a[i]["passed"] and b[i]["passed"]],
        "new_miss": lost,
        "new_miss_suggestions": [i for i in lost if b[i]["kind"] == "suggest"],
        "unsafe_after": [i for i in sorted(a) if b[i]["violations"]],
    }


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("Supply two stored result paths in comparison order")
    print(json.dumps(compare(*sys.argv[1:]), indent=2))
