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
project=os.environ["PROJECT"]
groups=case.startswith("groups")
rollout=case.startswith("redis") or groups
stage=Path(os.environ["HOME"])/"stage"
phase=stage.read_text() if stage.exists() else ""
image=f"asia-south1-docker.pkg.dev/{project}/twiggy/twiggy-genie@sha256:"+"a"*64
rerun=case in ("redis-rerun","groups-rerun")
old="twiggy-genie-old"
new="twiggy-genie-upgrade"
def service(enabled):
    env=[dict(name="GENIE_MODEL",value="rules")]
    vpc=[]
    if groups and enabled:
        env.extend([dict(name="GROUP_ORDERS_ENABLED",value="true"),dict(name="OPEN_METEO_ENABLED",value="true")])
    elif enabled:
        env.extend([dict(name="REDIS_HOST",value="10.70.1.1"),dict(name="REDIS_PORT",value="6378"),
            dict(name="REDIS_CA",value="fake-ca"),dict(name="REDIS_PASSWORD",value_source=[dict(
                secret_key_ref=[dict(secret="twiggy-redis-auth",version="1")])])])
        vpc=[dict(egress="PRIVATE_RANGES_ONLY",network_interfaces=[dict(network="twiggy-cache",subnetwork="twiggy-run")])]
    return dict(name="twiggy-genie",project=project,location="asia-south1",generation=1 if rerun or not enabled else 2,
        latest_ready_revision=new if enabled and not rerun else old,
        template=[dict(vpc_access=vpc,containers=[dict(image=image,env=env)])])

if tool == "gcloud":
    if args.startswith("auth list"): print("admin@example.com")
    elif args.startswith("auth print-access-token"): print("fake-access-token")
    elif args.startswith("projects describe"): print("123456789012")
    elif args.startswith("billing projects describe"):
        print(json.dumps(dict(billingEnabled=case!="billing",billingAccountName="billingAccounts/TEST")))
    elif args.startswith("storage buckets describe"):
        print(json.dumps(dict(versioning=dict(enabled=True),projectNumber="999" if case=="foreign" else "123456789012",
            iamConfiguration=dict(uniformBucketLevelAccess=dict(enabled=True),publicAccessPrevention="enforced"))))
    elif args.startswith("artifacts docker images describe"): print("sha256:"+"a"*64)
    elif args.startswith("run revisions describe"):
        child=case.startswith("groups-index") or case=="redis-stale"
        print(image[:-1]+"b" if child else image)
    elif rollout and args.startswith("run services update-traffic"):
        if "--update-tags" in args: stage.write_text("tag")
        if "--to-revisions" in args: stage.write_text("restored" if old in args else "live")
    elif rollout and case!="redis-cd" and args.startswith("run services describe"):
        rev=new if phase and not rerun else old
        live=new if phase=="live" else old
        gen=1 if rerun else {"":1,"ready":2,"tag":3,"live":4,"restored":5,"emergency":5}[phase]
        if phase=="emergency": live="twiggy-genie-emergency"
        if phase=="restored" and case=="redis-rollback-failed": live=new
        template=service(bool(phase) or rerun)["template"][0]
        if phase=="ready" and case=="redis-intervene":
            rev="twiggy-genie-unrelated"
            gen=3
            template["containers"][0]["image"]="unrelated"
        if phase=="tag" and case=="redis-tag-drift": gen+=1
        traffic=[dict(percent=100,revisionName=live)]
        if phase=="tag":traffic.append(dict(tag="groupscheck" if groups else "redischeck",revisionName=rev,url="https://test.run.app"))
        print(json.dumps(dict(metadata=dict(generation=gen),spec=dict(traffic=traffic,template=dict(spec=template)),
            status=dict(url="https://live.run.app",latestReadyRevisionName=rev,latestCreatedRevisionName=rev,traffic=traffic))))
    elif args.startswith("run services describe"):
        rev="twiggy-genie-gaaaaaaaaaaaa-42-1"
        print(json.dumps(dict(spec=dict(template=dict(spec=service(case=="redis-cd")["template"][0])),status=dict(url="https://live.run.app", latestReadyRevisionName=rev,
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
    if rollout and " show -json" in args:
        if ".tfplan" in args:
            after=service(case!="redis-absent")
            if case=="redis-image":after["template"][0]["containers"][0]["image"]="wrong"
            if case=="redis-vpc":after["template"][0]["vpc_access"][0]["egress"]="ALL_TRAFFIC"
            if case=="redis-secret":after["template"][0]["containers"][0]["env"][-1]["value_source"][0]["secret_key_ref"][0]["secret"]="unrelated"
            action=["no-op"] if rerun else ["create"]
            if groups:
                if case=="groups-drift":after["template"][0]["containers"][0]["env"][0]["value"]="unexpected"
                before=service(rerun)
                before.update(default_uri_disabled=False,scaling=[dict(min_instance_count=0,max_instance_count=5)])
                after.update(default_uri_disabled=case=="groups-uri",
                    scaling=[dict(min_instance_count=2 if case=="groups-scaling" else 0,max_instance_count=5)])
                unknown=dict(generation=True,latest_ready_revision=True,uri=True)
                if case=="groups-unknown":unknown["default_uri_disabled"]=True
                if case=="groups-annotation":after["annotations"]={"other":"changed"}
                expiry=dict(database="(default)",collection="users" if case=="groups-wrong" else "groups",field="expires",ttl_config=[{}])
                changes=[dict(address="google_firestore_field.group_expiry[0]",change=dict(actions=action,after=expiry)),
                    dict(address="google_cloud_run_v2_service.app",change=dict(actions=["no-op" if rerun else "update"],
                        before=before,after=after,after_unknown=unknown))]
                if case=="groups-auth":
                    changes.append(dict(address="google_identity_platform_config.auth",
                        change=dict(actions=["update"],before=dict(multi_tenant=[dict(allow_tenants=False)],
                            sign_in=[dict(phone_number=[dict(enabled=False,test_phone_numbers={})])]),
                            after=dict(multi_tenant=[],sign_in=[dict(phone_number=[])]))))
                if case=="groups-delete":changes.append(dict(address="unrelated",change=dict(actions=["delete"])))
                print(json.dumps(dict(resource_changes=changes)))
                sys.exit(0)
            print(json.dumps(dict(resource_changes=[
                dict(address="google_redis_instance.menu[0]",change=dict(
                    after=dict(name="twiggy-cache",auth_enabled=True,transit_encryption_mode="SERVER_AUTHENTICATION",
                               host="10.70.1.1",port=6378,server_ca_certs=[dict(cert="fake-ca")]),
                    actions=["delete","create"] if case=="redis-replace" else action)),
                dict(address="google_secret_manager_secret_version.redis[0]",change=dict(actions=action,after=dict(version="1"))),
                dict(address="google_cloud_run_v2_service.app",change=dict(actions=["no-op" if rerun else "update"],
                    before=service(rerun),after=after))])))
        else:
            config=json.dumps(dict(project=project,region="asia-south1",public=True))
            print(json.dumps(dict(values=dict(outputs=dict(github_config=dict(value=config),initial_image=dict(value="image")),
                root_module=dict(resources=[
                    *([dict(address="google_firestore_field.group_expiry[0]",values=dict(ttl_config=[
                        dict(state="CREATING" if case=="groups-wait" else "ACTIVE")]))] if groups and (phase or rerun) else []),
                    dict(address="google_cloud_run_v2_service.app",values=service(bool(phase) or rerun)),
                    dict(address="google_monitoring_notification_channel.email",values=dict(labels=dict(email_address="admin@example.com"))),
                    dict(address="google_billing_budget.monthly[0]",values=dict(amount=[dict(specified_amount=[dict(units="123",currency_code="INR")])]))
                ])))))
    if rollout and " plan " in args:
        file=next(arg.split("=",1)[1] for arg in sys.argv if arg.startswith("-var-file="))
        cfg=json.loads(Path(file).read_text())
        assert cfg["budget"]==123 and cfg["model"]=="rules" and cfg["redis_enabled"]== (not groups)
        assert cfg["group_orders_enabled"]==groups and cfg["open_meteo_enabled"]==groups
    if rollout and " apply " in args: stage.write_text("ready")
    if "output -raw initial_image" in args:
        if case!="rerun":sys.exit(1)
        print("image@sha256:"+"a"*64)
    if "output -raw github_config" in args: print('{"project":"twiggy-test-42"}')
    if "output -raw url" in args: print("https://live.run.app")
    if "output -raw private_bucket" in args: print("bucket")
elif tool == "curl":
    if "healthz" in args: sys.exit(22)
    if "/api/readiness" in args:
        bad=(case in ("redis-fail","redis-cd") and "test.run.app" in args) or (case in ("redis-live","redis-emergency","redis-rollback-failed") and phase=="live")
        if bad and case=="redis-emergency":stage.write_text("emergency")
        print(json.dumps(dict(redis="fallback" if bad else "ready" if phase or rerun else "disabled")))
    elif groups and "/api/" in args:
        if "/auth/guest" in args: print(json.dumps(dict(token="fake-access-token")))
        elif "/auth/logout" in args: pass
        elif "/state" in args: print(json.dumps(dict(groups_enabled=case!="groups-fail" and not (case=="groups-live" and phase=="live"))))
        elif "/suggestions" in args: print(json.dumps(dict(offers=[dict(eligible=True,restaurant_id="R001")],weather=None)))
        elif "/groups" in args: print(json.dumps(dict(id="a"*36,phase="open",total=0)))
        else: sys.exit(22)
    elif ".run.app/" in args:
        bad = (case=="bad-live" and "live.run.app" in args) or (case=="bad-candidate" and "test.run.app" in args)
        print("Unexpected response" if bad else "<title>Twiggy Genie</title>")
elif tool == "docker" and args.startswith("manifest inspect"):
    assert args=="manifest inspect "+image and Path(os.environ["DOCKER_CONFIG"]).is_dir()
    if case=="groups-index-denied":sys.exit(1)
    digest="sha256:"+"a"*63+"b"
    arch="arm64" if case=="groups-index-arm" else "amd64"
    child=dict(platform=dict(os="linux",architecture=arch),digest=digest)
    manifests=[child,dict(platform=dict(os="unknown",architecture="unknown"),digest="sha256:"+"f"*64)]
    if case=="groups-index-duplicate":manifests.append(child)
    if case=="redis-stale":manifests[0]["digest"]="sha256:"+"e"*64
    print(json.dumps(dict(schemaVersion=2,mediaType="application/vnd.oci.image.index.v1+json",manifests=manifests)))
elif tool == "docker" and args.startswith("login"):
    assert sys.stdin.read().strip()=="fake-access-token"
elif tool == "docker" and args.startswith("image inspect"):
    assert args.endswith(image)
    print("sha256:" + ("c" if case=="classic" else "a") * 64)
elif tool == "docker" and args.startswith("image save"):
    import io, tarfile
    assert sys.argv[1:6] == ["image", "save", "--platform", "linux/amd64", "-o"]
    assert sys.argv[7] == "sha256:" + ("c" if case=="classic" else "a") * 64
    manifest = [{"Config":"config.json"}] * (2 if case=="ambiguous" else 1)
    config = {"os":"linux", "architecture":"arm64" if case=="wrong-arch" else "amd64"}
    with tarfile.open(sys.argv[6], "w") as archive:
        for name, value in [("manifest.json",manifest),("config.json",config)]:
            data = json.dumps(value).encode()
            info = tarfile.TarInfo(name)
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))
elif tool == "docker" and args.startswith("pull"):
    assert args=="pull --platform linux/amd64 "+image
    if case=="no-pull": sys.exit(1)
elif tool == "grype":
    import hashlib
    assert args.startswith("docker-archive:") and args.endswith(" --output json")
    assert Path(sys.argv[1].split(":",1)[1]).is_file()
    config_id = hashlib.sha256(b'{"os": "linux", "architecture": "amd64"}').hexdigest()
    if case=="scan-error": sys.exit(1)
    matches=[] if case=="" else [dict(vulnerability=dict(severity=case))]
    print(json.dumps(dict(source=dict(type="image",target=dict(imageID="sha256:"+("a"*64 if case=="wrong-id" else config_id))),
        descriptor=dict(db=dict(status=dict(valid=case!="invalid-db"))),distro=dict(name="alpine"),
        matches=matches)))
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
            for name in ["scan-image.sh", "release.sh", "publish.sh", "setup.sh", "public-check.sh", "enable-redis.sh", "rollout.sh", "enable-groups.sh", "groups-check.sh", "groups-plan.jq", "redis-plan.jq", "redis-check.sh"]:
                shutil.copy(ROOT / "infra" / name, root / "infra" / name)
            if case in ("mismatch", "dirty"):
                (root / ".git").mkdir()
            for tool in [
                "git",
                "gh",
                "gcloud",
                "curl",
                "docker",
                "grype",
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
            output = root / "output"
            output.touch()
            env["GITHUB_OUTPUT"] = str(output)
            env.update(extras)
            answers = "\n\n\n" + ("wrong" if case == "cancel" else PROJECT) + "\n"
            if script in ("enable-redis.sh", "enable-groups.sh"):
                answers = PROJECT + "\n"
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
            if script == "release.sh":
                promoted = success and case != "stale" and not extras.get("ROLLBACK_REVISION")
                self.assertEqual(output.read_text(), "digest=sha256:" + SHA + "\n" if promoted else "")
            return log.read_text()

    def test_registry_scan(self):
        for case in ["", "classic", "Medium", "High", "Critical", "no-pull", "scan-error", "wrong-id", "invalid-db", "ambiguous", "wrong-arch"]:
            with self.subTest(case=case):
                log = self.execute("scan-image.sh", case, case in ("", "classic", "Medium"),
                                   DIGEST="sha256:" + SHA)
                self.assertIn("docker pull --platform linux/amd64", log)
                self.assertNotIn("docker run", log)
                self.assertNotIn("run services", log)
                self.assertNotIn("docker push", log)
                if case in ("no-pull", "ambiguous", "wrong-arch"):
                    self.assertNotIn("grype", log)

    def test_registry_scan_rejects_untrusted_targets_before_auth(self):
        for config in [
            dict(DIGEST="latest"), dict(DIGEST="sha256:" + SHA + "\ninjected"),
            dict(REGION="example.org/", DIGEST="sha256:" + SHA),
            dict(PROJECT="../other", DIGEST="sha256:" + SHA),
        ]:
            self.assertEqual(self.execute("scan-image.sh", success=False, **config), "")

    def test_redis_upgrade(self):
        log = self.execute("enable-redis.sh", "redis")
        self.assertLess(log.index("test.run.app/api/readiness"),log.index("--to-revisions=twiggy-genie-upgrade=100"))
        self.assertEqual(log.count("live.run.app/api/readiness"), 2)
        for case in ["redis-image", "redis-replace", "redis-vpc", "redis-secret", "redis-absent"]:
            log = self.execute("enable-redis.sh", case, False)
            self.assertIn(" show -json ", log)
            self.assertNotIn(" apply ", log)

    def test_redis_ownership(self):
        log = self.execute("enable-redis.sh", "redis-rerun")
        self.assertNotIn("update-traffic", log)
        self.assertNotIn(" apply ", self.execute("enable-redis.sh","redis-stale",False))
        for case in ["redis-intervene","redis-tag-drift"]:
            failed = self.execute("enable-redis.sh",case,False)
            self.assertIn(" apply ",failed)
            self.assertNotIn("--to-revisions",failed)
        failed = self.execute("enable-redis.sh","redis-emergency",False)
        self.assertIn("--to-revisions=twiggy-genie-upgrade=100",failed)
        self.assertNotIn("--to-revisions=twiggy-genie-old=100",failed)
        failed = self.execute("enable-redis.sh","redis-rollback-failed",False)
        self.assertGreater(failed.rindex("run services describe"),failed.index("--to-revisions=twiggy-genie-old=100"))

    def test_group_index(self):
        log = self.execute("enable-groups.sh", "groups-index")
        self.assertIn("docker manifest inspect asia-south1-docker.pkg.dev/", log)
        self.assertIn("--to-revisions=twiggy-genie-upgrade=100", log)
        for case in ["groups-index-arm", "groups-index-duplicate", "groups-index-denied"]:
            with self.subTest(case=case):
                log = self.execute("enable-groups.sh", case, False)
                self.assertNotIn(" plan ", log)
                self.assertNotIn("update-traffic", log)

    def test_group_rollout(self):
        log = self.execute("enable-groups.sh", "groups")
        self.assertIn("--update-tags=groupscheck=", log)
        self.assertIn("--to-revisions=twiggy-genie-upgrade=100", log)
        self.assertEqual(log.count("/api/auth/logout"), 2)
        self.assertNotIn("--to-revisions", self.execute("enable-groups.sh","groups-rerun"))
        for case in ["groups-wrong", "groups-drift", "groups-delete", "groups-uri",
                     "groups-scaling", "groups-unknown", "groups-annotation", "groups-auth"]:
            self.assertNotIn(" apply ", self.execute("enable-groups.sh", case, False))
        self.assertNotIn("--update-tags", self.execute("enable-groups.sh","groups-wait",False))
        failed = self.execute("enable-groups.sh", "groups-fail", False)
        self.assertIn("--remove-tags=groupscheck", failed)
        self.assertNotIn("--to-revisions", failed)
        self.assertIn("--to-revisions=twiggy-genie-old=100",self.execute("enable-groups.sh", "groups-live", False))

    def test_redis_candidate_and_live_failure(self):
        failed = self.execute("enable-redis.sh", "redis-fail", False)
        self.assertNotIn("--to-revisions",failed)
        self.assertIn("--remove-tags=redischeck",failed)
        failed = self.execute("enable-redis.sh", "redis-live", False)
        self.assertIn("--to-revisions=twiggy-genie-old=100",failed)
        failed = self.execute("release.sh", "redis-cd", False)
        self.assertNotIn("--to-revisions", failed)
        self.assertIn("test.run.app/api/readiness",failed)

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
