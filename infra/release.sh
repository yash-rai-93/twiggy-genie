#!/usr/bin/env bash
# Called by the keyless workflow on main. Only the image and traffic can change.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${PROJECT:?}" "${REGION:?}" "${PUBLIC:?}" "${RELEASE:?}"
[[ $PUBLIC == true || $PUBLIC == false ]] || exit 2
service=twiggy-genie
run_service() {
  local action=$1
  shift
  gcloud run services "$action" "$service" --region="$REGION" --project="$PROJECT" --quiet "$@"
}
health() {
  [[ $PUBLIC == false ]] && return 0
  [[ $1 == https://*.run.app ]] || return 1
  bash infra/public-check.sh "$1" || return 1
  if [[ ${expect_redis:-false} == true ]]; then
    bash infra/redis-check.sh "$1"
  fi
}
latest_main() {
  if [[ -n ${GITHUB_REPOSITORY:-} ]]; then
    local current
    current=$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha) ||
      { echo "Cannot verify main." >&2; exit 1; }
    [[ $current =~ ^[a-f0-9]{40}([a-f0-9]{24})?$ && ${#current} == "${#RELEASE}" ]] ||
      { echo "Invalid SHA for main." >&2; exit 1; }
    [[ $current == "$RELEASE" ]] ||
      { echo "A newer main commit exists. Skipping stale release."; exit 0; }
  fi
}

cleanup_failed_candidate() {
  local status=$?
  trap - EXIT
  run_service update-traffic --remove-tags=candidate ||
    echo "Check the candidate URL manually. Tag cleanup failed." >&2
  exit "$status"
}

latest_main
before=$(run_service describe --format=json)
url=$(jq -er '.status.url' <<<"$before")
previous=$(jq -er '.status.traffic[] | select(.percent == 100) | .revisionName' <<<"$before")
[[ $previous == twiggy-genie-* ]] || { echo "Expected a single live revision."; exit 1; }

if [[ -n ${ROLLBACK_REVISION:-} ]]; then
  [[ $ROLLBACK_REVISION =~ ^twiggy-genie-[a-z0-9-]+$ ]] || exit 2
  target=$ROLLBACK_REVISION
else
  expect_redis=$(jq 'any(.spec.template.spec.containers[0].env[]?; .name=="REDIS_HOST")' <<<"$before")
  image=$(bash infra/publish.sh)
  latest_main
  suffix="g${RELEASE:0:12}-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
  target="$service-$suffix"
  trap cleanup_failed_candidate EXIT
  run_service update --image="$image" --no-traffic --tag=candidate --revision-suffix="$suffix"
  check=$(run_service describe --format=json)
  jq -e --arg id "$target" '.status.latestReadyRevisionName == $id' <<<"$check" >/dev/null
  if [[ $PUBLIC == true ]]; then
    candidate=$(jq -er --arg id "$target" '.status.traffic[] | select(.tag=="candidate" and .revisionName==$id) | .url' <<<"$check")
    health "$candidate" || { echo 'Health check failed. Existing traffic retained.'; exit 1; }
  fi
  run_service update-traffic --remove-tags=candidate
  trap - EXIT
fi

latest_main
run_service update-traffic --to-revisions="$target=100"
if ! health "$url"; then
  echo "Live check failed. Restoring $previous."
  run_service update-traffic --to-revisions="$previous=100"
  exit 1
fi
echo "Serving $target at $url. Previous revision $previous."
# Only a healthy new deployment yields a digest for the separate scan job.
if [[ -z ${ROLLBACK_REVISION:-} && -n ${GITHUB_OUTPUT:-} ]]; then
  printf 'digest=%s\n' "${image##*@}" >>"$GITHUB_OUTPUT"
fi
