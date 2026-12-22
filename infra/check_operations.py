"""Read-only Cloud Shell checks for a public Twiggy deployment. Never print API payloads."""

import json
import re
import subprocess
import sys
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen


def read(url, token=None):
    headers = {"Authorization": "Bearer " + token} if token else {}
    with urlopen(Request(url, headers=headers), timeout=20) as response:
        return json.load(response)


def pages(get, url, field):
    token = None
    while True:
        page = get(url + ("?" + urlencode({"pageToken": token}) if token else ""))
        yield from page.get(field, [])
        token = page.get("nextPageToken")
        if not token:
            return


def audit(project, get, public=read):
    prefix = "projects/" + project
    region = "asia-south1"
    service = prefix + "/locations/" + region + "/services/twiggy-genie"
    run = get("https://run.googleapis.com/v2/" + service)
    template = run["template"]
    container = template["containers"][0]
    scale = template["scaling"]
    limits = container["resources"]["limits"]
    url = run["uri"]
    if not re.fullmatch(r"https://[a-z0-9.-]+\.run\.app", url):
        raise ValueError("Unexpected endpoint")
    live = [
        r["revision"].split("/")[-1]
        for r in run["trafficStatuses"]
        if r.get("percent") == 100
    ]
    redis = any(e["name"] == "REDIS_HOST" for e in container["env"])
    status = public(url + "/api/readiness").get("redis")
    monitor = "https://monitoring.googleapis.com/v3/" + prefix + "/"
    channels = {
        c["name"]
        for c in pages(get, monitor + "notificationChannels", "notificationChannels")
        if c.get("type") == "email"
        and c.get("enabled", True)
        and c.get("displayName") == "Twiggy operations"
        and c.get("verificationStatus") != "UNVERIFIED"
    }
    probes = {
        p["name"].split("/")[-1]
        for p in pages(get, monitor + "uptimeCheckConfigs", "uptimeCheckConfigs")
        if p.get("monitoredResource", {}).get("labels", {}).get("host")
        == urlsplit(url).hostname
        and p.get("httpCheck", {}).get("path") == "/"
        and p["httpCheck"].get("validateSsl")
        and p["httpCheck"].get("useSsl")
        and p.get("period") == "300s"
    }
    policies = [
        p
        for p in pages(get, monitor + "alertPolicies", "alertPolicies")
        if p.get("enabled") and channels.intersection(p.get("notificationChannels", []))
    ]
    checks = {
        "traffic": live == [run["latestReadyRevision"].split("/")[-1]]
        and not run.get("reconciling"),
        "capacity": scale.get("minInstanceCount", 0) == 0
        and scale.get("maxInstanceCount") == 5
        and template.get("maxInstanceRequestConcurrency") == 40
        and limits.get("cpu") in ("1", "1000m")
        and limits.get("memory") in ("1Gi", "1024Mi"),
        "redis_mode": status == ("ready" if redis else "disabled"),
        "https_alert": any(
            p.get("displayName") == "Twiggy failed health checks"
            and any(
                json.dumps(probe) in c.get("conditionThreshold", {}).get("filter", "")
                for c in p.get("conditions", [])
                for probe in probes
            )
            for p in policies
        ),
    }
    if redis:
        checks["redis_alerts"] = {
            "Twiggy Redis memory pressure",
            "Twiggy rate limiter or menu cache degraded",
        } <= {p.get("displayName") for p in policies}
    number = get("https://cloudresourcemanager.googleapis.com/v3/" + prefix)["name"]
    billing = get("https://cloudbilling.googleapis.com/v1/" + prefix + "/billingInfo")
    account = billing["billingAccountName"]
    if not re.fullmatch(r"billingAccounts/[A-Z0-9-]+", account):
        raise ValueError("Invalid billing scope")
    checks["budget"] = False
    for budget in pages(
        get,
        "https://billingbudgets.googleapis.com/v1/" + account + "/budgets",
        "budgets",
    ):
        scope = budget.get("budgetFilter", {})
        if budget.get("displayName") != "Twiggy " + project or scope.get(
            "projects"
        ) != [number]:
            continue
        money = budget.get("amount", {}).get("specifiedAmount", {})
        checks["budget"] = bool(
            billing.get("billingEnabled")
            and int(money.get("units", 0)) > 0
            and scope.get("creditTypesTreatment") == "EXCLUDE_ALL_CREDITS"
            and scope.get("calendarPeriod") == "MONTH"
            and {0.5, 0.8, 1}
            <= {t["thresholdPercent"] for t in budget.get("thresholdRules", [])}
            and channels.intersection(
                budget.get("notificationsRule", {}).get(
                    "monitoringNotificationChannels", []
                )
            )
        )
        break
    return checks


if __name__ == "__main__":
    if len(sys.argv) != 2 or not re.fullmatch(
        "[a-z][a-z0-9-]{4,28}[a-z0-9]", sys.argv[1]
    ):
        sys.exit("Usage: python3 infra/check_operations.py PROJECT_ID")
    try:
        bearer = subprocess.check_output(
            ["gcloud", "auth", "print-access-token"], text=True
        ).strip()
        result = audit(sys.argv[1], lambda url: read(url, bearer))
    except Exception as exc:
        sys.exit(
            "Incomplete audit. Check permissions, billing, service and readiness. "
            + type(exc).__name__
        )
    print(json.dumps(result, sort_keys=True))
    sys.exit(0 if all(result.values()) else 1)
