#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
unset TWIGGY_SYNTHETIC_OPENAI_KEY OPENAI_API_KEY EVAL_URL NODE_OPTIONS
case "${1:-enable}" in
  enable)
    python3 -B infra/gpt_setup.py preflight
    # shellcheck disable=SC1091
    source scripts/runtime.sh
    npm ci --omit=dev --ignore-scripts --no-fund --no-audit
    npm run data
    ;;
  disable) ;;
  *) echo 'Usage: bash infra/enable-gpt.sh [enable|disable]' >&2; exit 2 ;;
esac
python3 -B infra/gpt_setup.py "${1:-enable}"
