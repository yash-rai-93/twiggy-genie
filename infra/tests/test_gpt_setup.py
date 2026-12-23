import json
import os
from uuid import uuid4
from pathlib import Path
import sys
import unittest
from unittest.mock import patch, Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import gpt_setup as gate


class GateTest(unittest.TestCase):
    def setUp(self):
        self.docs = {}
        self.key = "sk-" + "x" * 40
        self.metrics = dict(snapshot=gate.MODEL, provider="openai", models=[gate.MODEL],
                            total=40, passed=36, attempted_calls=35, unknown_cost_calls=0,
                            errors=0, violations=0, model_mismatches=[], fallback_ids=[],
                            actual_charge_usd=None, model_usd=0.025, input_tokens=3000,
                            output_tokens=700, extraction_p95_ms=2000)

    def fake(self, name, **kwargs):
        p = patch.object(gate, name, **kwargs)
        self.addCleanup(p.stop)
        return p.start()

    def operator(self):
        def request(url, method="GET", body=None, **kwargs):
            if method == "GET":
                self.assertTrue(url.startswith(gate.DB))
                return self.docs.get(url.removeprefix(gate.DB))
            self.assertEqual((url, method), (gate.DB.rstrip("/") + ":commit", "POST"))
            write, = body["writes"]
            path = write["update"]["name"].split("/documents/")[1]
            before = self.docs.get(path)
            self.assertEqual(write["currentDocument"], {"updateTime": before["updateTime"]}
                             if before else {"exists": False})
            self.assertNotIn(self.key, json.dumps(body))
            timestamp = str(int(before["updateTime"]) + 1 if before else 1)
            self.docs[path] = dict(write["update"], updateTime=timestamp)
            return {"writeResults": [{"updateTime": timestamp}]}

        self.fake("request", side_effect=request)
        self.fake("readiness", return_value="disabled")
        self.fake("service", return_value=("https://example.invalid", "rev"))
        self.fake("credential", return_value="1")
        self.wait = self.fake("wait_ready")

        def paid(version):
            reservation = gate.write(gate.RECEIPT, None, "reserved", version)
            gate.write(gate.RECEIPT, reservation, "passed", version)

        return self.fake("evaluate", side_effect=paid)

    def phase(self):
        return gate.values(self.docs[gate.CONTROL])["phase"]

    def test_enable_rollback_and_reenable_without_repayment(self):
        paid = self.operator()
        gate.main("enable")
        self.assertEqual(self.phase(), "live")
        gate.main("disable")
        self.assertEqual(self.phase(), "disabled")
        gate.main("enable")
        self.assertEqual(self.phase(), "live")
        paid.assert_called_once_with("1")

    def test_interrupted_payment_stays_reserved(self):
        paid = self.operator()
        gate.write(gate.RECEIPT, None, "reserved", "1")
        with self.assertRaises(gate.Stop):
            gate.main("enable")
        paid.assert_not_called()
        self.assertNotIn(gate.CONTROL, self.docs)

    def test_changed_revision_and_unhealthy_runtime(self):
        self.operator()
        self.wait.side_effect = [None, gate.Stop("readiness")]
        with self.assertRaises(gate.Stop):
            gate.main("enable")
        self.assertEqual(self.phase(), "disabled")
        gate.service.side_effect = [("url", "rev1"), ("url", "rev2")]
        self.wait.side_effect = None
        with self.assertRaises(gate.Stop):
            gate.main("enable")
        self.assertEqual(self.phase(), "staged")

    def test_no_key_prompt_on_old_backend(self):
        self.fake("service", return_value=("url", "rev"))
        self.fake("request", return_value={"redis": "disabled"})
        credentials = self.fake("credential")
        with self.assertRaises(gate.Stop):
            gate.main("enable")
        credentials.assert_not_called()

    @unittest.skipUnless(os.getenv("FIRESTORE_EMULATOR_HOST") == "127.0.0.1:8180",
                         "Requires the local demo Firestore emulator")
    def test_real_firestore_preconditions(self):
        # Exercise REST encoding and Firestore's timestamp precision. Never use
        # Cloud credentials or a production document for this test.
        with patch.object(gate, "PROJECT", "demo-twiggy"), patch.object(
                gate, "DB", "http://127.0.0.1:8180/v1/projects/demo-twiggy/databases/(default)/documents/"):
            self.fake("cloud", return_value="owner")
            path = "modelTests/" + uuid4().hex
            first = gate.write(path, None, "reserved", "1")
            with self.assertRaises(gate.Stop):
                gate.write(path, None, "reserved", "1")
            gate.write(path, first, "passed", "1")
            with self.assertRaises(gate.Stop):
                gate.write(path, first, "disabled", "1")
            self.assertEqual(gate.values(gate.read(path)), gate.record("passed", "1"))

    def test_score_gate(self):
        self.assertTrue(gate.acceptable(self.metrics))
        for field, value in dict(snapshot="other", attempted_calls=34, unknown_cost_calls=1,
                                 errors=1, violations=1, passed=35, fallback_ids=[1],
                                 model_mismatches=[2], extraction_p95_ms=9001,
                                 model_usd=1.1, input_tokens=250000).items():
            self.assertFalse(gate.acceptable({**self.metrics, field: value}), field)

    def test_failed_runner_never_approves_or_exposes_key_in_command(self):
        self.fake("request", return_value={"payload": {
            "data": gate.base64.b64encode(self.key.encode()).decode()}})
        write = self.fake("write")
        report = self.fake("REPORT")
        report.read_text.return_value = json.dumps({"summary": self.metrics})
        with patch("subprocess.run", return_value=Mock(returncode=1)) as run:
            with self.assertRaises(gate.Stop):
                gate.evaluate("1")
        self.assertNotIn(self.key, str(run.call_args.args))
        write.assert_called_once_with(gate.RECEIPT, None, "reserved", "1")


if __name__ == "__main__":
    unittest.main()
