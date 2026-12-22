#!/usr/bin/env bash
# The release job provides only the promoted digest. Never resolve a moving tag.
set -euo pipefail
: "${PROJECT:?}" "${REGION:?}" "${DIGEST:?}"
[[ $PROJECT =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ &&
   $REGION =~ ^[a-z]+-[a-z]+[0-9]+$ &&
   $DIGEST =~ ^sha256:[a-f0-9]{64}$ ]] || exit 2
host="$REGION-docker.pkg.dev"
image="$host/$PROJECT/twiggy/twiggy-genie@$DIGEST"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
(
  export DOCKER_CONFIG="$work/auth"
  mkdir "$DOCKER_CONFIG"
  gcloud auth print-access-token | docker login -u oauth2accesstoken --password-stdin "https://$host"
  docker pull --platform linux/amd64 "$image"
)
rm -f -- "$work/auth/config.json"
id=$(docker image inspect --format '{{.Id}}' "$image")
[[ $id =~ ^sha256:[a-f0-9]{64}$ ]] || exit 2
echo "Scanning published $DIGEST (linux/amd64 $id)"
# Inspect the downloaded image without starting it. Keep the raw report private.
grype "docker:$id" --output json >"$work/report.json"
jq -e --arg id "$id" '
  .descriptor.db.status.valid == true and .source.type == "image" and
  .source.target.imageID == $id and .distro.name == "alpine" and
  (.matches | type == "array")
' "$work/report.json" >/dev/null
jq -r '
  "Grype \(.descriptor.version), database \(.descriptor.db.status.built)",
  "Matches: \(.matches | length)",
  (.matches | group_by(.vulnerability.severity)[] |
   "\(.[0].vulnerability.severity): \(length)")
' "$work/report.json"
if ! jq -e 'all(.matches[]; .vulnerability.severity != "Critical" and
     .vulnerability.severity != "High")' "$work/report.json" >/dev/null; then
  echo "High or critical findings. Review this digest before release sign-off." >&2
  exit 1
fi
