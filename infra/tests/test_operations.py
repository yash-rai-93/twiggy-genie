import io
import sys
from contextlib import redirect_stderr
from urllib.error import HTTPError
from unittest.mock import patch
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from check_operations import audit, read


class Checks(unittest.TestCase):
    def setUp(self):
        self.resources = {
            "twiggy-genie": dict(
                uri="https://example.run.app",
                latestReadyRevision="rev",
                trafficStatuses=[dict(percent=100, revision="rev")],
                template=dict(
                    scaling=dict(maxInstanceCount=5),
                    maxInstanceRequestConcurrency=40,
                    containers=[
                        dict(resources=dict(limits=dict(cpu="1", memory="1Gi")), env=[])
                    ],
                ),
            ),
            "notificationChannels": dict(
                notificationChannels=[
                    dict(name="chan", type="email", displayName="Twiggy operations")
                ]
            ),
            "uptimeCheckConfigs": dict(
                uptimeCheckConfigs=[
                    dict(
                        name="projects/123/checks/id",
                        monitoredResource=dict(labels=dict(host="example.run.app")),
                        period="300s",
                        httpCheck=dict(path="/", validateSsl=True, useSsl=True),
                    )
                ]
            ),
            "alertPolicies": dict(
                alertPolicies=[
                    dict(
                        enabled=True,
                        displayName="Twiggy failed health checks",
                        conditions=[
                            dict(
                                conditionThreshold=dict(
                                    filter='metric.label.check_id = "id"'
                                )
                            )
                        ],
                        notificationChannels=["chan"],
                    )
                ]
            ),
            "demo-check": dict(name="projects/123"),
            "billingInfo": dict(
                billingEnabled=True, billingAccountName="billingAccounts/TEST"
            ),
            "budgets": dict(nextPageToken="more"),
            "budgets?pageToken=more": dict(
                budgets=[
                    dict(
                        displayName="Twiggy demo-check",
                        budgetFilter=dict(
                            projects=["projects/123"],
                            calendarPeriod="MONTH",
                            creditTypesTreatment="EXCLUDE_ALL_CREDITS",
                        ),
                        amount=dict(specifiedAmount=dict(units="5000")),
                        thresholdRules=[
                            dict(thresholdPercent=t) for t in (0.5, 0.8, 1)
                        ],
                        notificationsRule=dict(monitoringNotificationChannels=["chan"]),
                    )
                ]
            ),
        }

    def check(self, mode="disabled"):
        def resource(key):
            value = self.resources[key]
            if isinstance(value, Exception):
                raise value
            return value

        def get(url):
            return resource(url.split("/")[-1])

        def public(url):
            self.assertEqual(url, "https://example.run.app/api/readiness")
            if isinstance(mode, Exception):
                raise mode
            return dict(redis=mode)

        self.stderr = io.StringIO()
        with redirect_stderr(self.stderr):
            return audit("demo-check", get, public, lambda _: resource("billingInfo"))

    def test_pagination_and_baseline(self):
        self.assertTrue(all(self.check().values()))

    def test_budget_denied_on_second_page(self):
        body = b'{"error":{"message":"private","status":"PERMISSION_DENIED","details":[{"reason":"SERVICE_DISABLED"},{"reason":"PRIVATE_MESSAGE"}]}}'
        self.resources["budgets?pageToken=more"] = HTTPError(
            "private", 403, "private", {}, io.BytesIO(body)
        )
        result = self.check()
        self.assertIsNone(result.pop("budget"))
        self.assertTrue(all(result.values()))
        self.assertEqual(
            self.stderr.getvalue(),
            "billingbudgets.budgets.list: HTTP 403 PERMISSION_DENIED SERVICE_DISABLED\n",
        )

    def test_unavailable_readiness(self):
        result = self.check(
            HTTPError("private", 503, "private", {}, io.BytesIO(b"private"))
        )
        self.assertIsNone(result.pop("redis_mode"))
        self.assertTrue(all(result.values()))
        self.assertEqual(self.stderr.getvalue(), "public readiness: HTTP 503\n")

    def test_read_failures_are_isolated(self):
        for field, missing in [
            ("twiggy-genie", {"traffic", "capacity", "redis_mode", "https_alert"}),
            ("billingInfo", {"billingEnabled", "budget"}),
            ("demo-check", {"budget"}),
            ("notificationChannels", {"email_channel", "budget", "https_alert"}),
            ("alertPolicies", {"https_alert"}),
            ("uptimeCheckConfigs", {"https_alert"}),
        ]:
            with self.subTest(field=field), patch.dict(
                self.resources, {field: TimeoutError("private")}
            ):
                result = self.check()
                self.assertEqual({k for k, v in result.items() if v is None}, missing)
                self.assertNotIn(False, result.values())
                self.assertNotIn("private", self.stderr.getvalue())

    def test_disabled_billing_and_missing_budget(self):
        with patch.dict(self.resources, {"billingInfo": {"billingEnabled": False}}):
            result = self.check()
            self.assertIs(result["billingEnabled"], False)
            self.assertIs(result["budget"], False)
        self.resources["budgets"] = {}
        self.assertIs(self.check()["budget"], False)

    @patch("check_operations.urlopen")
    def test_quota_project_and_no_public_credentials(self, mock_open):
        mock_open.return_value.__enter__.return_value.read.return_value = b"{}"
        read("https://billingbudgets.googleapis.com/v1/", "fixture", "demo-check")
        req = mock_open.call_args.args[0]
        self.assertEqual(req.get_header("X-goog-user-project"), "demo-check")
        self.assertEqual(req.get_header("Authorization"), "Bearer fixture")
        self.assertFalse(req.headers)
        read("https://example.run.app/api/readiness")
        self.assertFalse(mock_open.call_args.args[0].header_items())

    def test_channel_aliases_are_project_scoped(self):
        channel = "projects/demo-check/notificationChannels/42"
        self.resources["notificationChannels"]["notificationChannels"][0][
            "name"
        ] = channel
        self.resources["alertPolicies"]["alertPolicies"][0]["notificationChannels"] = [
            channel
        ]
        links = self.resources["budgets?pageToken=more"]["budgets"][0][
            "notificationsRule"
        ]
        links["monitoringNotificationChannels"] = [
            "projects/123/notificationChannels/42"
        ]
        self.assertTrue(all(self.check().values()))
        links["monitoringNotificationChannels"] = [
            "projects/999/notificationChannels/42"
        ]
        self.assertFalse(self.check()["budget"])

    def test_disabled_channel(self):
        self.resources["notificationChannels"]["notificationChannels"][0][
            "enabled"
        ] = False
        result = self.check()
        self.assertFalse(result["budget"])
        self.assertFalse(result["https_alert"])

    def test_missing_threshold(self):
        self.resources["budgets?pageToken=more"]["budgets"][0]["thresholdRules"].pop()
        self.assertFalse(self.check()["budget"])

    def test_wrong_revision_and_scale(self):
        run = self.resources["twiggy-genie"]
        run["latestReadyRevision"] = "unexpected"
        run["template"]["scaling"]["maxInstanceCount"] = 50
        self.assertFalse(self.check()["traffic"])
        self.assertFalse(self.check()["capacity"])

    def test_redis_mismatch_and_alerts(self):
        self.resources["twiggy-genie"]["template"]["containers"][0]["env"] = [
            dict(name="REDIS_HOST")
        ]
        self.assertFalse(self.check()["redis_mode"])
        self.assertFalse(self.check("ready")["redis_alerts"])
        for name in [
            "Twiggy Redis memory pressure",
            "Twiggy rate limiter or menu cache degraded",
        ]:
            self.resources["alertPolicies"]["alertPolicies"].append(
                dict(displayName=name, enabled=True, notificationChannels=["chan"])
            )
        self.assertTrue(all(self.check("ready").values()))


if __name__ == "__main__":
    unittest.main()
