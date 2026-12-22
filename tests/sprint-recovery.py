"""Exercise an export and cold import on two disposable local Firestore emulators."""
import os
from pathlib import Path
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
env = os.environ.copy()
env.update(JAVA_HOME=str(root / ".cache/jre25"), GOOGLE_CLOUD_PROJECT="demo-twiggy")
env["PATH"] = env["JAVA_HOME"] + "/bin:" + env["PATH"]
command = [str(root / "node_modules/.bin/firebase"), "emulators:exec",
           "--project", "demo-twiggy", "--only", "firestore"]
with tempfile.TemporaryDirectory() as folder:
    snapshot = str(Path(folder) / "synthetic")
    for action, option in [("seed", "--export-on-exit"), ("verify", "--import")]:
        subprocess.run([*command, option + "=" + snapshot,
                        "node --import tsx tests/sprint-recovery.mjs " + action],
                       cwd=root, env=env, check=True, timeout=120)
