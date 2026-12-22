#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm ci
npm run data
if ! command -v chromium >/dev/null; then npx playwright install chromium; fi
npx firebase setup:emulators:firestore
npm run doctor
