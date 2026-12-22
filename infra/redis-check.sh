#!/usr/bin/env bash
set -euo pipefail
[[ $1 =~ ^https://[a-z0-9.-]+\.run\.app$ ]] || exit 1
# Direct VPC egress may take a while to become available at cold start.
curl -fsS --retry 8 --retry-all-errors --retry-delay 5 --max-time 12 --retry-max-time 90 "$1/api/readiness" |
  jq -e '.redis == "ready"' >/dev/null
