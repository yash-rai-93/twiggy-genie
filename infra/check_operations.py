"""Read-only Cloud Shell checks for a public Twiggy deployment. Never print API payloads."""

import json
import re
import subprocess
import sys
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen


def read(url, token=None, project=None):
    request = Request(url)
    if token:
        # Never forward credentials on redirects or to the public readiness URL.
        request.add_unredirected_header("Authorization", "Bearer " + token)
        request.add_unredirected_header("X-Goog-User-Project", project)
    with urlopen(request, timeout=20) as response:
        return json.load(response)


def billing_info(project):
    return json.loads(
        subprocess.check_output(
            [
                "gcloud",
                "billing",
                "projects",
                "describe",
                project,
                "--format=json(billingEnabled,billingAccountName)",
                "--quiet",
            ],
            stderr=subprocess.DEVNULL,
            text=True,
            timeout=45,
        )
    )


def attempt(label, operation):
    """Report only a fixed label and safe error codes. None means unknown."""
    try:
        return operation()
    except HTTPError as exc:
        detail = f"HTTP {exc.code}"
        try:
            error = json.loads(exc.read(65536))["error"]
            for code in [
                error.get("status"),
                *(d.get("reason") for d in error.get("details", [])),
            ]:
                if code in {
                    "PERMISSION_DENIED",
                    "SERVICE_DISABLED",
                    "SERVICE_USAGE_DENIED",
                    "IAM_PERMISSION_DENIED",
                    "USER_PROJECT_DENIED",
                    "UNAUTHENTICATED",
                    "ACCESS_TOKEN_SCOPE_INSUFFICIENT",
                    "NOT_FOUND",
                    "INVALID_ARGUMENT",
                    "RESOURCE_EXHAUSTED",
                    "QUOTA_EXCEEDED",
                    "RATE_LIMIT_EXCEEDED",
                }:
                    detail += " " + code
        except (ValueError, KeyError, TypeError, AttributeError, OSError):
            pass
    except Exception as exc:
        detail = type(exc).__name__
    print(f"{label}: {detail}", file=sys.stderr)
    return None


def pages(get, url, field):
    token = None
    while True:
        page = get(url + ("?" + urlencode({"pageToken": token}) if token else ""))
        yield from page.get(field, [])
        token = page.get("nextPageToken")
        if not token:
            return


def check_budget(project, get, billing, number, channels):
    account = billing.get("billingAccountName", "")
    if not re.fullmatch(r"billingAccounts/[A-Z0-9-]+", account):
        raise ValueError("Invalid billing scope")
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
        configured = (
            int(money.get("units", 0)) > 0
            and scope.get("creditTypesTreatment") == "EXCLUDE_ALL_CREDITS"
            and scope.get("calendarPeriod") == "MONTH"
            and {0.5, 0.8, 1}
            <= {t["thresholdPercent"] for t in budget.get("thresholdRules", [])}
        )
        if not configured:
            print(
                "budget: check amount, period, credits and thresholds", file=sys.stderr
            )
            return False
        if channels is None:
            return None
        linked = bool(
            channels.intersection(
                budget.get("notificationsRule", {}).get(
                    "monitoringNotificationChannels", []
                )
            )
        )
        if not linked:
            print("budget: operations email not linked or inactive", file=sys.stderr)
        return linked
    print("budget: no matching project budget", file=sys.stderr)
    return False


def check_service(run, public, checks):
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
    redis = any(e["name"] == "REDIS_HOST" for e in container.get("env", []))
    latest = run["latestReadyRevision"].split("/")[-1]
    checks["traffic"] = live == [latest] and not run.get("reconciling")
    checks["capacity"] = (
        scale.get("minInstanceCount", 0) == 0
        and scale.get("maxInstanceCount") == 5
        and template.get("maxInstanceRequestConcurrency") == 40
        and limits.get("cpu") in ("1", "1000m")
        and limits.get("memory") in ("1Gi", "1024Mi")
    )
    checks["redis_mode"] = attempt(
        "public readiness",
        lambda: public(url + "/api/readiness").get("redis")
        == ("ready" if redis else "disabled"),
    )
    return redis


def check_https(url, configs, policies):
    probes = {
        p["name"].split("/")[-1]
        for p in configs
        if p.get("monitoredResource", {}).get("labels", {}).get("host")
        == urlsplit(url).hostname
        and p.get("httpCheck", {}).get("path") == "/"
        and p["httpCheck"].get("validateSsl")
        and p["httpCheck"].get("useSsl")
        and p.get("period") == "300s"
    }
    return any(
        p.get("displayName") == "Twiggy failed health checks"
        and any(
            json.dumps(probe) in c.get("conditionThreshold", {}).get("filter", "")
            for c in p.get("conditions", [])
            for probe in probes
        )
        for p in policies
    )


def audit(project, get, public=read, billing_reader=billing_info):
    prefix = "projects/" + project
    monitor = "https://monitoring.googleapis.com/v3/" + prefix + "/"

    def monitoring(field):
        return attempt(
            "monitoring." + field, lambda: list(pages(get, monitor + field, field))
        )

    checks = dict.fromkeys(
        [
            "billingEnabled",
            "email_channel",
            "budget",
            "traffic",
            "capacity",
            "redis_mode",
            "https_alert",
        ]
    )
    billing = attempt(
        "gcloud billing projects describe", lambda: billing_reader(project)
    )
    if billing is not None:
        checks["billingEnabled"] = billing.get("billingEnabled", False)
    number = attempt(
        "cloudresourcemanager.projects.get",
        lambda: get("https://cloudresourcemanager.googleapis.com/v3/" + prefix)["name"],
    )
    records = monitoring("notificationChannels")
    channels = None
    if records is not None:
        channels = {
            c["name"]
            for c in records
            if c.get("type") == "email"
            and c.get("enabled", True)
            and c.get("displayName") == "Twiggy operations"
            and c.get("verificationStatus") != "UNVERIFIED"
        }
        # Billing and Monitoring can serialize the same channel with a project
        # number or ID. Only accept aliases belonging to this project.
        if number:
            for name in list(channels):
                owner, separator, key = name.partition("/notificationChannels/")
                if separator and owner in (prefix, number):
                    channels.update(base + separator + key for base in (prefix, number))
        checks["email_channel"] = bool(channels)
    if checks["billingEnabled"] is False:
        checks["budget"] = False
    elif checks["billingEnabled"] and number:
        checks["budget"] = attempt(
            "billingbudgets.budgets.list",
            lambda: check_budget(project, get, billing, number, channels),
        )

    service = prefix + "/locations/asia-south1/services/twiggy-genie"
    run = attempt(
        "run.services.get", lambda: get("https://run.googleapis.com/v2/" + service)
    )
    redis = None
    if run is not None:
        redis = attempt(
            "Cloud Run configuration", lambda: check_service(run, public, checks)
        )
    configs = monitoring("uptimeCheckConfigs")
    policies = monitoring("alertPolicies")
    if redis:
        checks["redis_alerts"] = None
    if policies is not None and channels is not None:
        linked = [
            p
            for p in policies
            if p.get("enabled")
            and channels.intersection(p.get("notificationChannels", []))
        ]
        if configs is not None and run is not None:
            checks["https_alert"] = attempt(
                "HTTPS policy", lambda: check_https(run["uri"], configs, linked)
            )
        if redis:
            checks["redis_alerts"] = {
                "Twiggy Redis memory pressure",
                "Twiggy rate limiter or menu cache degraded",
            } <= {p.get("displayName") for p in linked}
    return checks


if __name__ == "__main__":
    if len(sys.argv) != 2 or not re.fullmatch(
        "[a-z][a-z0-9-]{4,28}[a-z0-9]", sys.argv[1]
    ):
        sys.exit("Usage: python3 infra/check_operations.py PROJECT_ID")
    project = sys.argv[1]
    bearer = attempt(
        "gcloud auth print-access-token",
        lambda: subprocess.check_output(
            ["gcloud", "auth", "print-access-token", "--quiet"],
            text=True,
            stderr=subprocess.DEVNULL,
            timeout=45,
        ).strip(),
    )
    if not bearer:
        sys.exit("Check your active Cloud Shell sign-in.")
    result = attempt(
        "audit", lambda: audit(project, lambda url: read(url, bearer, project))
    )
    if result is None:
        sys.exit(1)
    print(json.dumps(result, sort_keys=True))
    sys.exit(0 if all(result.values()) else 1)
