#!/usr/bin/env bash
# Build the verified catalogue into the image. Nothing here needs a GitHub key.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PROJECT:?}" "${REGION:?}" "${RELEASE:?}"
[[ $RELEASE =~ ^[a-f0-9]{40}([a-f0-9]{24})?$ ]] || exit 2
host="$REGION-docker.pkg.dev"
repo="$host/$PROJECT/twiggy/twiggy-genie"
tag="$repo:$RELEASE"

python3 scripts/data.py >&2
docker build --platform linux/amd64 --tag "$tag" . >&2
# Keep Docker login material out of the user's regular configuration.
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
trap 'rm -f "$DOCKER_CONFIG/config.json"; rmdir "$DOCKER_CONFIG" 2>/dev/null || true' EXIT
gcloud auth print-access-token | docker login -u oauth2accesstoken --password-stdin "https://$host" >&2
docker push "$tag" >&2
digest=$(gcloud artifacts docker images describe "$tag" --project="$PROJECT" --format='value(image_summary.digest)')
[[ $digest =~ ^sha256:[0-9a-f]{64}$ ]] || { echo 'Registry digest missing' >&2; exit 1; }
printf '%s@%s\n' "$repo" "$digest"
