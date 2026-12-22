"""Offline unit and process-boundary checks using the verified build cache."""
import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import urllib.error

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import data


class Batch(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = (ROOT / ".data" / data.ARCHIVE).read_bytes()
        cls.files, cls.counts = data.decode(cls.raw)

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name) / ".data"
        self.root.mkdir()
        (self.root / data.ARCHIVE).write_bytes(self.raw)

    def run_install(self):
        result = {}
        data.install(self.root, result)
        return result

    def test_install_replay_and_repair(self):
        self.assertEqual(self.run_install()["status"], "installed")
        paths = [self.root / n for n in [*self.files, "manifest.json", data.ARCHIVE]]
        identity = [(p.stat().st_ino, p.stat().st_mtime_ns) for p in paths]
        self.assertEqual(self.run_install()["status"], "unchanged")
        self.assertEqual(identity, [(p.stat().st_ino, p.stat().st_mtime_ns) for p in paths])
        paths[0].write_bytes(b"partial")
        self.assertEqual(self.run_install()["status"], "installed")
        self.assertEqual(paths[0].read_bytes(), self.files[paths[0].name])
        manifest = json.loads(paths[-2].read_bytes())
        self.assertEqual(manifest["files"], {k: data.sha(v) for k, v in self.files.items()})
        self.assertEqual(manifest["counts"], self.counts)
        self.assertEqual(manifest["sha256"], data.DIGEST)
        for timestamp in ["yesterday", "2026-01-01T01:00:00"]:
            paths[-2].write_text(json.dumps({**manifest, "installed_at": timestamp}))
            self.assertEqual(self.run_install()["status"], "installed")

    def test_bad_cache_and_failed_refresh_preserve_prior_release(self):
        self.run_install()
        target = self.root / data.ARCHIVE
        target.write_bytes(b"broken")
        before = {p: p.read_bytes() for p in self.root.iterdir()}
        with patch.object(data, "download", return_value=b"wrong"), self.assertRaises(ValueError):
            self.run_install()
        self.assertEqual(before, {p: p.read_bytes() for p in self.root.iterdir()})
        with patch.object(data, "download", return_value=self.raw):
            self.assertEqual(self.run_install()["status"], "installed")
        self.assertEqual(target.read_bytes(), self.raw)

    def test_rollback_after_partial_publication(self):
        self.run_install()
        marker = self.root / "manifest.json"
        before = {p: p.read_bytes() for p in self.root.iterdir()}
        replace = os.replace

        def fail_marker(src, dest):
            if dest == marker:
                raise OSError("injected marker failure")
            replace(src, dest)

        with patch("data.os.replace", side_effect=fail_marker), self.assertRaises(OSError):
            data.publish(self.root, {"dishes.json": b"new", "new.json": b"test"}, {})
        self.assertEqual(before, {p: p.read_bytes() for p in self.root.iterdir()})

    def test_multiple_optimized_writers(self):
        processes = [subprocess.Popen([sys.executable, "-OB", str(ROOT / "scripts/data.py")],
                                      cwd=self.root.parent, stdout=subprocess.PIPE,
                                      stderr=subprocess.PIPE) for _ in range(4)]
        events = []
        for proc in processes:
            out, err = proc.communicate(timeout=20)
            self.assertEqual((proc.returncode, err), (0, b""))
            event = json.loads(out)
            self.assertEqual(event["event"], "catalogue.install.v1")
            self.assertEqual(event["counts"], self.counts)
            self.assertFalse({"text", "profile", "token"} & event.keys())
            events.append(event["status"])
        self.assertCountEqual(events, ["installed"] + ["unchanged"] * 3)

    def test_error_redaction_and_late_failure(self):
        err = io.StringIO()
        with patch("data.compare_csv", side_effect=[None, ValueError("private-value")]), \
                contextlib.redirect_stderr(err):
            self.assertEqual(data.main(self.root), 1)
        self.assertNotIn("private-value", err.getvalue())
        self.assertEqual(json.loads(err.getvalue())["stage"], "validate")
        self.assertFalse(list(self.root.glob("*.json")))

    def test_schema_drift_duplicates_and_invalid_distributions(self):
        for table, key, value in [
            ("restaurants", "lat", float("nan")), ("restaurants", "lng", 181),
            ("restaurants", "open_hours", "29:00-08:00"), ("restaurants", "city", "Mumbai"),
            ("restaurants", "id", "R002"), ("restaurants", "new_field", True),
            ("dishes", "price", True), ("dishes", "price", 0), ("dishes", "spice_level", 6),
            ("dishes", "restaurant_id", "R999"), ("dishes", "restaurant_id", "R002"),
            ("dishes", "allergens", ["egg", "egg"]), ("dishes", "allergens", ["unknown"]),
            ("dishes", "name", "  "), ("dishes", "rating", None),
            ("intents", "text", ""), ("intents", "expect", {"new_flag": True}),
            ("intents", "profile", {}), ("intents", "id", True),
        ]:
            with self.subTest(table=table, field=key):
                batch = {k: json.loads(self.files[k+".json"]) for k in data.FIELDS}
                batch[table][0][key] = value
                with self.assertRaises(ValueError):
                    data.validate(batch)
        with self.assertRaises(ValueError):
            data.unique_object([("id", 1), ("id", 2)])

    def test_csv_shape(self):
        header = data.FIELDS["dishes"].replace(" ", ",").encode() + b"\n"
        for body in [b"wrong_header\n", header, header + b"missing,values\n"]:
            with self.assertRaises((ValueError, TypeError)):
                data.compare_csv("dishes", json.loads(self.files["dishes.json"]), body)

    def test_transient_retries_and_permanent_error(self):
        with patch("data.time.sleep") as wait, patch("data.urllib.request.urlopen",
                side_effect=[TimeoutError(), ConnectionError(), io.BytesIO(self.raw)]) as request:
            self.assertEqual(data.download(), self.raw)
            self.assertEqual(request.call_count, 3)
            self.assertEqual([c.args[0] for c in wait.call_args_list], [1, 2])
        with patch("data.urllib.request.urlopen",
                side_effect=urllib.error.HTTPError(data.URL, 404, "missing", {}, None)) as request:
            with self.assertRaises(urllib.error.HTTPError):
                data.download()
            self.assertEqual(request.call_count, 1)

    def test_reject_oversize_source(self):
        with patch("data.urllib.request.urlopen", return_value=io.BytesIO(b"x" * (data.LIMIT+1))):
            with self.assertRaises(ValueError):
                data.download()


if __name__ == "__main__":
    unittest.main()
