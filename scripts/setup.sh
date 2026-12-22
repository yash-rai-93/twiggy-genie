#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/runtime.sh
bash scripts/gcloud.sh
npm ci
npm run data
if ! command -v chromium >/dev/null; then npx playwright install chromium; fi
bash scripts/emulators.sh --setup
npx firebase setup:emulators:firestore
npm run doctor

sha256sum package-lock.json > .cache/npm-fingerprint
