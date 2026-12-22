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
# With the containerd image store, Docker can return the manifest list ID.
# Grype reports the config digest of the selected platform instead. Derive
# that digest from the exact archive we give to the scanner.
ref=$(docker image inspect --format '{{.Id}}' "$image")
[[ $ref =~ ^sha256:[a-f0-9]{64}$ ]] || exit 2
archive="$work/image.tar"
docker image save --platform linux/amd64 -o "$archive" "$ref"
id=$(python3 - "$archive" <<'PYTHON'
import hashlib, json, sys, tarfile
with tarfile.open(sys.argv[1], "r:") as image:
    manifest, = json.load(image.extractfile("manifest.json"))
    config = image.extractfile(manifest["Config"]).read()
    info = json.loads(config)
    if (info.get("os"), info.get("architecture")) != ("linux", "amd64"):
        sys.exit("Unexpected image platform")
    print("sha256:" + hashlib.sha256(config).hexdigest())
PYTHON
)
echo "Published $DIGEST, Docker $ref, linux/amd64 config $id"
grype "docker-archive:$archive" --output json >"$work/report.json"
jq -e --arg id "$id" '
  .descriptor.db.status.valid == true and .source.type == "image" and
  .source.target.imageID == $id and .distro.name == "alpine" and
  (.matches | type == "array")
' "$work/report.json" >/dev/null || {
  echo "Invalid scanner report, database, OS or image config digest" >&2
  exit 1
}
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
