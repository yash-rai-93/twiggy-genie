#!/usr/bin/env bash
set -euo pipefail
exec bash "$(dirname "$0")/rollout.sh" redis "${1:?Expected project ID}"
