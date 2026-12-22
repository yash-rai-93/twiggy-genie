import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from check_operations import audit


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
        def public(url):
            self.assertEqual(url, "https://example.run.app/api/readiness")
            return dict(redis=mode)

        return audit(
            "demo-check", lambda url: self.resources[url.split("/")[-1]], public
        )

    def test_pagination_and_baseline(self):
        self.assertTrue(all(self.check().values()))

    def test_disabled_channel(self):
        self.resources["notificationChannels"]["notificationChannels"][0]["enabled"] = (
            False
        )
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
