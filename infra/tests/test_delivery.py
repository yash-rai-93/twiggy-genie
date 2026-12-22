"""Offline CLI boundary tests. No Google credentials or network are used."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
PROJECT = "twiggy-test-42"
SHA = "a" * 64
TARGET = "twiggy-genie-gaaaaaaaaaaaa-42-1"

FAKE = r"""#!/usr/bin/env python3
from pathlib import Path
import json, os, sys
tool = Path(sys.argv[0]).name
args = " ".join(sys.argv[1:])
with open(os.environ["LOG"], "a") as f:
    print(tool, args, file=f)
case = os.environ.get("CASE")
if tool == "gcloud":
    if args.startswith("auth list"): print("admin@example.com")
    elif args.startswith("auth print-access-token"): print("fake-access-token")
    elif args.startswith("projects describe"): print("123456789012")
    elif args.startswith("billing projects describe"):
        print(json.dumps(dict(billingEnabled=case!="billing",billingAccountName="billingAccounts/TEST")))
    elif args.startswith("storage buckets describe"):
        print(json.dumps(dict(projectNumber="999" if case=="foreign" else "123456789012",
            iamConfiguration=dict(uniformBucketLevelAccess=dict(enabled=True),publicAccessPrevention="enforced"))))
    elif args.startswith("artifacts docker images describe"): print("sha256:"+"a"*64)
    elif args.startswith("run services describe"):
        rev="twiggy-genie-gaaaaaaaaaaaa-42-1"
        print(json.dumps(dict(status=dict(url="https://live.run.app", latestReadyRevisionName=rev,
            traffic=[dict(percent=100,revisionName="twiggy-genie-old"),
                     dict(tag="candidate",revisionName=rev,url="https://test.run.app")]))))
elif tool == "git":
    if args.startswith("rev-parse"): print(("b" if case=="mismatch" else "a")*64)
    if args.startswith("status") and case=="dirty": print(" M Dockerfile")
elif tool == "gh":
    if "--jq .sha" in args:
        if case=="gh-error": sys.exit(1)
        if case=="empty": sys.exit(0)
        print("not-a-sha" if case=="malformed" else ("b" if case=="stale" else "a")*64)
    elif args.startswith("api "): print(json.dumps(dict(id=1506668000,owner=dict(id=132800857),
        default_branch="main",permissions=dict(push=True))))
elif tool == "terraform":
    if "output -raw initial_image" in args:
        if case!="rerun":sys.exit(1)
        print("image@sha256:"+"a"*64)
    if "output -raw github_config" in args: print('{"project":"twiggy-test-42"}')
    if "output -raw url" in args: print("https://live.run.app")
    if "output -raw private_bucket" in args: print("bucket")
elif tool == "curl":
    if "healthz" in args: sys.exit(22)
    if ".run.app/" in args:
        bad = (case=="bad-live" and "live.run.app" in args) or (case=="bad-candidate" and "test.run.app" in args)
        print("Unexpected response" if bad else "<title>Twiggy Genie</title>")
elif tool == "docker" and args.startswith("login"):
    assert sys.stdin.read().strip()=="fake-access-token"
elif tool == "sha256sum":
    if "-c" in args:sys.stdin.read()
    else:print("digest")
"""


class Delivery(unittest.TestCase):
    def execute(self, script, case="", success=True, **extras):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "infra").mkdir()
            (root / "scripts").mkdir()
            (root / "scripts/data.py").write_text("pass")
            for name in ["release.sh", "publish.sh", "setup.sh", "public-check.sh"]:
                shutil.copy(ROOT / "infra" / name, root / "infra" / name)
            if case in ("mismatch", "dirty"):
                (root / ".git").mkdir()
            for tool in [
                "git",
                "gh",
                "gcloud",
                "curl",
                "docker",
                "terraform",
                "unzip",
                "sha256sum",
            ]:
                path = root / tool
                path.write_text(FAKE)
                path.chmod(0o700)
            log = root / "calls"
            log.touch()
            env = dict(
                PATH=temp + ":" + os.environ["PATH"],
                HOME=temp,
                LOG=str(log),
                CASE=case,
                PROJECT=PROJECT,
                REGION="asia-south1",
                RELEASE=SHA,
                PUBLIC="true",
                GITHUB_RUN_ID="42",
                GITHUB_RUN_ATTEMPT="1",
                GITHUB_REPOSITORY="yash-rai-93/twiggy-genie",
            )
            env.update(extras)
            answers = "\n\n\n" + ("wrong" if case == "cancel" else PROJECT) + "\n"
            proc = subprocess.run(
                ["bash", str(root / "infra" / script), PROJECT, SHA],
                input=answers,
                text=True,
                capture_output=True,
                env=env,
                timeout=30,
            )
            self.assertEqual(proc.returncode == 0, success, proc.stderr + proc.stdout)
            self.assertNotIn(
                "fake-access-token", proc.stdout + proc.stderr + log.read_text()
            )
            return log.read_text()

    def test_setup(self):
        log = self.execute("setup.sh")
        self.assertIn("docker push", log)
        self.assertLess(
            log.index("terraform -chdir=infra/terraform apply"),
            log.index("gh variable set"),
        )
        self.assertIn("gh variable set TWIGGY_GCP", log)
        self.assertNotIn("docker push", self.execute("setup.sh", "rerun"))

    def test_wrong_project_or_billing(self):
        for case in ["billing", "cancel", "foreign"]:
            log = self.execute("setup.sh", case, False)
            self.assertNotIn("terraform -chdir", log)
            self.assertNotIn("docker push", log)
            if case != "foreign":
                self.assertNotIn("gcloud services enable", log)

    def test_unverified_checkout(self):
        for case in ["mismatch", "dirty"]:
            log = self.execute("setup.sh", case, False)
            self.assertNotIn("gcloud", log)

    def test_candidate_before_traffic(self):
        log = self.execute("release.sh")
        self.assertLess(
            log.index("test.run.app/"), log.index("--to-revisions=" + TARGET)
        )
        self.assertIn("--no-traffic", log)
        self.assertIn("@sha256:", log)
        failed = self.execute("release.sh", "bad-candidate", False)
        self.assertNotIn("--to-revisions", failed)
        self.assertIn("--remove-tags=candidate", failed)
        self.assertEqual(log.count("--remove-tags=candidate"), 1)

    def test_failed_lookup_blocks_deployment(self):
        for case in ["gh-error", "malformed", "empty"]:
            log = self.execute("release.sh", case, False)
            self.assertNotIn("gcloud", log)
            self.assertNotIn("docker push", log)

    def test_rollback(self):
        log = self.execute("release.sh", "bad-live", False)
        self.assertIn("--to-revisions=twiggy-genie-old=100", log)
        log = self.execute("release.sh", ROLLBACK_REVISION="twiggy-genie-previous")
        self.assertIn("--to-revisions=twiggy-genie-previous=100", log)
        self.assertNotIn("docker push", log)

    def test_old_commit(self):
        self.assertNotIn("docker push", self.execute("release.sh", "stale"))


if __name__ == "__main__":
    unittest.main()
