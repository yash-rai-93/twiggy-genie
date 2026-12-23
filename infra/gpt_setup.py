"""Operator-only Cloud Shell gate. Never echo HTTP bodies or secret-bearing exceptions."""
import base64
import getpass
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
import warnings

PROJECT = "twiggy-genie-12"
SERVICE = "twiggy-genie"
RUNTIME = f"twiggy-runtime@{PROJECT}.iam.gserviceaccount.com"
MODEL = "gpt-5.4-2026-03-05"
SECRET = "twiggy-gpt54"
SM = f"https://secretmanager.googleapis.com/v1/projects/{PROJECT}/secrets"
DB = f"https://firestore.googleapis.com/v1/projects/{PROJECT}/databases/(default)/documents/"
CONTROL = "modelControl/gpt54"
RECEIPT = "modelSpend/gpt54-readiness-v1"
REPORT = Path("results/gpt-5.4.json")


class Stop(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def require(condition, message):
    if not condition:
        raise Stop(message)


def cloud(*args):
    result = subprocess.run(["gcloud", *args, "--project", PROJECT, "--quiet"],
                            capture_output=True, text=True, timeout=90)
    require(result.returncode == 0, "Check Cloud Shell login and permissions for " + args[0])
    return result.stdout.strip()


def request(url, method="GET", body=None, missing=False, public=False):
    headers = {"Content-Type": "application/json"}
    if not public:
        headers["Authorization"] = "Bearer " + cloud("auth", "print-access-token")
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, method=method, data=data, headers=headers)
    try:
        with urllib.request.build_opener(NoRedirect).open(req, timeout=20) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        if missing and error.code == 404:
            return None
        raise Stop(f"{req.host} {method} returned HTTP {error.code}. Check permissions and concurrent changes.") from None


def read(path):
    return request(DB + path, missing=True)


def values(doc):
    return {k: v["stringValue"] for k, v in doc["fields"].items()} if doc else {}


def record(phase, version):
    return {"model": MODEL, "phase": phase, "version": version}


def write(path, previous, phase, version):
    # Send timestamps as JSON. Query-parameter preconditions on PATCH can
    # silently lose the timestamp in Firestore REST implementations.
    condition = ({"updateTime": previous["updateTime"]} if previous else {"exists": False})
    fields = {k: {"stringValue": v} for k, v in record(phase, version).items()}
    name = f"projects/{PROJECT}/databases/(default)/documents/{path}"
    result = request(DB.rstrip("/") + ":commit", "POST", {"writes": [{
        "update": {"name": name, "fields": fields}, "currentDocument": condition,
    }]})
    return {"fields": fields, "updateTime": result["writeResults"][0]["updateTime"]}


def service():
    result = json.loads(cloud("run", "services", "describe", SERVICE,
                              "--region=asia-south1", "--format=json"))
    status = result["status"]
    require(result["spec"]["template"]["spec"]["serviceAccountName"] == RUNTIME,
            "Unexpected Cloud Run service identity.")
    require(status["latestReadyRevisionName"] == status["latestCreatedRevisionName"] and
            [t["revisionName"] for t in status["traffic"] if t.get("percent")] ==
            [status["latestReadyRevisionName"]] and
            sum(t.get("percent", 0) for t in status["traffic"]) == 100,
            "Wait for a single healthy serving revision.")
    return status["url"], status["latestReadyRevisionName"]


def readiness(url):
    response = request(url + "/api/readiness", public=True)
    phase = response.get("gpt54")
    require(phase in ("disabled", "staged", "live", "unavailable"),
            "Deploy the reviewed #88 backend before entering any key.")
    return phase


def wait_ready(url, expected):
    for _ in range(25):
        if readiness(url) == expected:
            return
        time.sleep(5)
    raise Stop("Runtime could not verify " + expected + " status. Check secret access and IAM propagation.")


def credential():
    target = SM + "/" + SECRET
    info = request(target, missing=True)
    if not info:
        print("Use a dedicated OpenAI project key with Responses API access. Never paste it into chat.")
        require(sys.stdin.isatty(), "Run interactively in Cloud Shell.")
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            key = getpass.getpass("OpenAI API key (hidden): ").strip()
        require(re.fullmatch(r"sk-[a-zA-Z0-9_-]{20,}", key), "Invalid key format.")
        request(SM + "?secretId=" + SECRET, "POST", {
            "replication": {"automatic": {}}, "labels": {"purpose": "twiggy-gpt54"}})
        added = request(target + ":addVersion", "POST", {
            "payload": {"data": base64.b64encode(key.encode()).decode()}})
        require(added["name"].endswith("/versions/1"), "Unexpected secret version.")
    else:
        require(info.get("labels", {}).get("purpose") == "twiggy-gpt54",
                "An unrelated secret has the same name. No change made.")
    metadata = request(target + "/versions/latest")
    version = metadata["name"].split("/")[-1]
    require(metadata["state"] == "ENABLED" and re.fullmatch(r"[1-9][0-9]{0,17}", version),
            "Expected an enabled numeric secret version.")
    cloud("secrets", "add-iam-policy-binding", SECRET, "--member=serviceAccount:" + RUNTIME,
          "--role=roles/secretmanager.secretAccessor", "--condition=None")
    return version


def acceptable(s):
    return (
        s["snapshot"] == MODEL and s["provider"] == "openai" and
        s["models"] == [MODEL] and s["total"] == 40 and 36 <= s["passed"] <= 40 and
        s["attempted_calls"] == 35 and s["unknown_cost_calls"] == 0 and
        s["errors"] == s["violations"] == 0 and s["model_mismatches"] == s["fallback_ids"] == [] and
        s["actual_charge_usd"] is None and 0 < s["model_usd"] <= 0.875 and
        0 < s["input_tokens"] <= 35 * 7000 and 0 < s["output_tokens"] <= 35 * 500 and
        0 < s["extraction_p95_ms"] <= 9000
    )


def evaluate(version):
    payload = request(f"{SM}/{SECRET}/versions/{version}:access")["payload"]["data"]
    key = base64.b64decode(payload).decode()
    require(re.fullmatch(r"sk-[a-zA-Z0-9_-]{20,}", key), "Invalid secret format.")
    REPORT.unlink(missing_ok=True)
    reservation = write(RECEIPT, None, "reserved", version)
    print("Running the one-time synthetic gate. Up to 35 calls, no automatic retries.", flush=True)
    result = subprocess.run(
        ["node", "--import", "tsx", "packages/evals/run.ts", "--provider=gpt-5.4",
         "--allow-paid-synthetic"], env={"PATH": os.environ["PATH"], "STORE": "memory",
         "GENIE_MODEL": "rules", "TWIGGY_SYNTHETIC_OPENAI_KEY": key,
         "TWIGGY_SYNTHETIC_MAX_CALLS": "35"}, stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=600)
    require(REPORT.is_file(), "No synthetic report. The one-time allowance stays reserved.")
    summary = json.loads(REPORT.read_text())["summary"]
    print(json.dumps({k: summary[k] for k in ("passed", "total", "violations", "errors",
          "attempted_calls", "unknown_cost_calls", "model_usd", "extraction_p95_ms")}))
    require(result.returncode == 0 and acceptable(summary),
            "Synthetic checks failed. GPT stays off. No automatic paid rerun.")
    write(RECEIPT, reservation, "passed", version)


def main(mode):
    if mode == "disable":
        current = read(CONTROL)
        if current:
            write(CONTROL, current, "disabled", values(current)["version"])
        print("GPT disabled in Firestore. Budget records retained.")
        wait_ready(service()[0], "disabled")
        return
    require(mode in ("preflight", "enable"), "Unknown command.")
    url, revision = service()
    phase = readiness(url)
    if mode == "preflight":
        print(f"Checked {PROJECT} {revision}, GPT status {phase}.")
        return
    current = read(CONTROL)
    approved = values(read(RECEIPT))
    if values(current).get("phase") == "live":
        require(phase == "live", "Live configuration unhealthy. Disable and investigate.")
        print("GPT already live. No synthetic calls made.")
        return
    require(not approved or approved.get("phase") == "passed",
            "The one-time test was already reserved. GPT remains off. No paid retry.")
    version = credential()
    require(not approved or approved == record("passed", version),
            "No approval for this secret version. No paid retry.")
    staged = write(CONTROL, current, "staged", version)
    wait_ready(url, "staged")
    if not approved:
        evaluate(version)
    require(service() == (url, revision), "Revision changed. Rerun after deployment settles.")
    live = write(CONTROL, staged, "live", version)
    try:
        wait_ready(url, "live")
    except BaseException:
        write(CONTROL, live, "disabled", version)
        print("Readiness failed. Rolled back to Gemini.")
        raise
    print(f"{MODEL} live on {revision}. Daily limit USD 5 across replicas (200 reserved attempts per UTC day).")


if __name__ == "__main__":
    try:
        main(sys.argv[1])
    except Stop as error:
        sys.exit(str(error))
    except (Exception, KeyboardInterrupt) as error:
        sys.exit(f"Stopped ({type(error).__name__}). Check /api/readiness. Run disable to restore Gemini.")
