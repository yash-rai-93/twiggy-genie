#!/usr/bin/env bash
# Google intercepts /healthz externally. The container startup probe still uses it.
set -euo pipefail
[[ $1 == https://*.run.app ]] || exit 1
curl -fsS --retry 6 --retry-all-errors --retry-delay 5 --max-time 30 "$1/" |
  grep -F '<title>Twiggy Genie' >/dev/null
