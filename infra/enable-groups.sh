#!/usr/bin/env bash
set -euo pipefail
exec bash "$(dirname "$0")/rollout.sh" groups "${1:?Expected project ID}"
