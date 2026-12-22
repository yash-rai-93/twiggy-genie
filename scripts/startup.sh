#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/runtime.sh
if [[ ! -x node_modules/.bin/tsx || ! -e .cache/npm-fingerprint ]] || ! sha256sum --status -c .cache/npm-fingerprint; then
 npm ci
 mkdir -p .cache
 sha256sum package-lock.json > .cache/npm-fingerprint
fi
npm run data
npm run doctor
npm run check
