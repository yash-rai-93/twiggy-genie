#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/runtime.sh
export PATH="$PWD/.cache/google-cloud-sdk/bin:$PATH"
if [[ -x .cache/jre25/bin/java ]]; then .cache/jre25/bin/java --version | head -1; fi
node --version
npm --version
java --version | head -1
git --version
gh --version | head -1
if command -v gcloud >/dev/null; then gcloud --version | head -1; else echo 'gcloud missing for deploy'; fi
sha256sum package-lock.json .data/twiggy-v1.zip
gh auth status --hostname github.com >/dev/null 2>&1
gh api user --jq .login
gh repo view --json nameWithOwner,viewerPermission,visibility
git ls-remote origin HEAD
gh issue list --limit 10
gh pr list --limit 10
