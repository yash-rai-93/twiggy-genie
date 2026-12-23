#!/usr/bin/env bash
# One-time owner operation on an existing public deployment. Keep CD idle.
set -euo pipefail
set +x
umask 077
cd "$(dirname "$0")/.."
die() { echo "$*" >&2; exit 1; }
mode=${1:?Expected rollout mode}
project=${2:?Expected project ID}
case "$mode" in
  redis) marker=REDIS_HOST ;;
  groups) marker=GROUP_ORDERS_ENABLED ;;
  *) die 'Unknown mode.' ;;
esac
tag="${mode}check"
[[ $project =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]] || die 'Invalid project.'
export CLOUDSDK_CORE_PROJECT="$project" TF_IN_AUTOMATION=1 TF_INPUT=0 TF_WORKSPACE=default
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
[[ $number =~ ^[0-9]{6,20}$ ]] || die 'Project unavailable.'
bucket="twiggy-tf-$number"
gcloud storage buckets describe "gs://$bucket" --raw --format=json |
  jq -e --arg n "$number" '(.projectNumber|tostring)==$n and .iamConfiguration.uniformBucketLevelAccess.enabled and .iamConfiguration.publicAccessPrevention=="enforced" and .versioning.enabled' >/dev/null ||
  die 'Expected an existing private, versioned state bucket owned by this project.'
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
curl -fsSL --retry 3 https://releases.hashicorp.com/terraform/1.12.2/terraform_1.12.2_linux_amd64.zip -o "$temp/tf.zip"
echo "1eaed12ca41fcfe094da3d76a7e9aa0639ad3409c43be0103ee9f5a1ff4b7437  $temp/tf.zip" | sha256sum -c -
unzip -oq "$temp/tf.zip" terraform -d "$temp"
export PATH="$temp:$PATH" TF_DATA_DIR="$temp/data"
tf() {
  local token
  token=$(gcloud auth print-access-token)
  GOOGLE_OAUTH_ACCESS_TOKEN="$token" terraform -chdir=infra/terraform "$@"
}
tf init -reconfigure -lockfile=readonly -backend-config="bucket=$bucket" -backend-config=prefix=twiggy/v1
tf validate
# Never write the complete state to disk or stdout. Recover the original install settings.
tf show -json | jq -e --arg p "$project" --arg n "$number" --arg mode "$mode" '
  .values as $v | ($v.outputs.github_config.value | fromjson) as $g |
  select($g.project==$p and $g.public and $g.region=="asia-south1") |
  ($v.root_module.resources | map({key:.address,value:.values}) | from_entries) as $r |
  $r["google_billing_budget.monthly[0]"].amount[0].specified_amount[0] as $budget |
  $r["google_cloud_run_v2_service.app"] as $app |
  select($app.name=="twiggy-genie" and $app.project==$p and $app.location==$g.region) |
  {project_id:$p,project_number:$n,region:$g.region,public:true,redis_enabled:($mode=="redis" or $r["google_redis_instance.menu[0]"]!=null),
   observability_dashboard_enabled:($r["google_monitoring_dashboard.observability[0]"]!=null),
   retain_group_ttl:($r["google_firestore_field.group_expiry[0]"]!=null),
   group_orders_enabled:($mode=="groups" or any($app.template[0].containers[0].env[]; .name=="GROUP_ORDERS_ENABLED" and .value=="true")),
   open_meteo_enabled:($mode=="groups" or any($app.template[0].containers[0].env[]; .name=="OPEN_METEO_ENABLED" and .value=="true")),
   model:($app.template[0].containers[0].env[] | select(.name=="GENIE_MODEL").value),
   image:$v.outputs.initial_image.value,
   alert_email:$r["google_monitoring_notification_channel.email"].labels.email_address,
   budget:($budget.units // 0 | tonumber),currency:($budget.currency_code // "INR")} |
  select(.alert_email and .model and .image)' >"$temp/stack.tfvars.json" ||
  die 'Existing public Twiggy stack not found.'
account=$(gcloud billing projects describe "$project" --format=json |
  jq -er 'select(.billingEnabled) | .billingAccountName | split("/")[-1]')
export TF_VAR_billing_account="$account"
region=asia-south1
service() {
  local action=$1
  shift
  gcloud run services "$action" twiggy-genie --region="$region" --project="$project" --quiet "$@"
}
describe() { service describe --format=json; }
active() {
  jq -er '[.status.traffic[] | select(.percent==100)] | select(length==1) | .[0].revisionName'
}
before=$(describe)
previous=$(active <<<"$before")
url=$(jq -er '.status.url' <<<"$before")
[[ $previous == twiggy-genie-* && $url =~ ^https://[a-z0-9.-]+\.run\.app$ ]] || die 'Unexpected deployment.'
jq -e --arg prev "$previous" --arg marker "$marker" '
  (.spec.traffic | length)==1 and .spec.traffic[0].revisionName==$prev and
  (.spec.traffic[0].latestRevision!=true) and .status.latestReadyRevisionName==.status.latestCreatedRevisionName and
  (.status.latestReadyRevisionName==$prev or any(.spec.template.spec.containers[0].env[]; .name==$marker))
' <<<"$before" >/dev/null || die 'Wait for a stable, pinned release with no candidate tags.'
# The service may pin an OCI index while Run reports its linux/amd64 child
# on the serving revision. Terraform must keep the service's original reference.
repo="$region-docker.pkg.dev/$project/twiggy/twiggy-genie"
image=$(jq -er '.spec.template.spec.containers[0].image' <<<"$before")
serving_image=$(gcloud run revisions describe "$previous" --project="$project" --region="$region" --format='value(spec.containers[0].image)')
for ref in "$image" "$serving_image"; do
  [[ $ref == "$repo@sha256:"* && ${ref##*:} =~ ^[0-9a-f]{64}$ ]] ||
    die 'Service and revision must both use immutable Twiggy digests.'
done
if [[ $image != "$serving_image" ]]; then
  # Keep the short-lived registry credential out of the operator's Docker config.
  (
    export DOCKER_CONFIG="$temp/docker"
    mkdir "$DOCKER_CONFIG"
    gcloud auth print-access-token | docker login -u oauth2accesstoken --password-stdin "https://$region-docker.pkg.dev" >/dev/null
    docker manifest inspect "$image" > "$temp/index.json"
  )
  jq -e --arg child "${serving_image##*@}" '
    .schemaVersion==2 and
    (.mediaType=="application/vnd.oci.image.index.v1+json" or
     .mediaType=="application/vnd.docker.distribution.manifest.list.v2+json") and
    ([.manifests[] | select(.platform.os=="linux" and .platform.architecture=="amd64") | .digest] == [$child])
  ' "$temp/index.json" >/dev/null ||
    die 'Serving image is not the unique linux/amd64 image in the template index. No apply.'
  echo 'Verified the serving linux/amd64 image in the pinned release index.'
fi
curl -fsS --max-time 30 "$url/api/readiness" |
  jq -e '.redis=="disabled" or .redis=="ready"' >/dev/null ||
  die 'Deploy the reviewed backend with readiness support first.'
tf plan -input=false -lock-timeout=120s -var-file="$temp/stack.tfvars.json" -out="$temp/rollout.tfplan"
if ! tf show -json "$temp/rollout.tfplan" | jq -e -f "infra/$mode-plan.jq" >/dev/null; then
  # Do not print state, secrets or raw plan JSON in diagnostics.
  tf show -json "$temp/rollout.tfplan" | jq -r '
    .resource_changes[] | select(.change.actions!=["no-op"]) |
    [.address, (.change.actions|join("/"))] | @tsv' >&2
  die 'Plan contains a deletion, replacement or unexpected change. No apply.'
fi
increment=$(tf show -json "$temp/rollout.tfplan" | jq -er --arg img "$image" '
  .resource_changes[] | select(.address=="google_cloud_run_v2_service.app") | .change |
  select(.after.template[0].containers[0].image==$img) |
  if .actions==["update"] then 1 else 0 end') || die 'Planned image differs from serving digest.'
if [[ $mode == redis ]]; then
  echo "Private 1 GiB Standard HA Memorystore in $region runs continuously and incurs charges."
else
  echo 'Enable two-hour sandbox tables, Firestore TTL and non-commercial Open-Meteo city estimates.'
  echo 'Firestore operations including TTL deletes are billable. The checks create empty test tables.'
fi
echo 'Check the plan above. Keep GitHub deployments paused until this finishes.'
read -rp "Type $project to apply and promote the verified revision: " answer
[[ $answer == "$project" ]] || die 'Cancelled before apply.'
generation=$(jq -er '.metadata.generation' <<<"$before")
[[ $(describe | jq -er '.metadata.generation') == "$generation" ]] || die 'Deployment changed. Replan.'
tf apply -input=false -lock-timeout=120s "$temp/rollout.tfplan"
if [[ $mode == groups ]]; then
  tf show -json | jq -e 'any(.values.root_module.resources[];
    .address=="google_firestore_field.group_expiry[0]" and .values.ttl_config[0].state=="ACTIVE")' >/dev/null ||
    die 'Group expiry is not ACTIVE yet. Traffic unchanged. Check Firestore TTL and rerun.'
fi
# Bind the rollout to the actual Terraform result, never an arbitrary latest revision.
generation=$((generation + increment))
target=$(tf show -json | jq -er --arg img "$image" --arg g "$generation" '
  .values.root_module.resources[] | select(.address=="google_cloud_run_v2_service.app") | .values |
  select((.generation|tostring)==$g and .template[0].containers[0].image==$img) |
  .latest_ready_revision | split("/")[-1]') || die 'Unexpected Terraform revision or generation.'
[[ $target =~ ^twiggy-genie-[a-z0-9-]+$ ]] || die 'Missing Terraform revision.'
verify_route() {
  local serving=$1
  current=$(describe)
  [[ $(active <<<"$current") == "$serving" ]] || die 'Traffic moved. Stop and inspect Cloud Run.'
  jq -e --arg marker "$marker" --arg g "$generation" --arg rev "$target" --arg img "$image" '
    (.metadata.generation|tostring)==$g and .status.latestCreatedRevisionName==$rev and
    .status.latestReadyRevisionName==$rev and .spec.template.spec.containers[0].image==$img and
    any(.spec.template.spec.containers[0].env[]; .name==$marker and (.value|length)>0)
  ' <<<"$current" >/dev/null || die 'Service changed. No further traffic updates.'
}
probe() {
  local url=$1
  if [[ $mode == redis ]] || jq -e '.redis_enabled' "$temp/stack.tfvars.json" >/dev/null; then
    bash infra/redis-check.sh "$url" || return 1
  fi
  if [[ $mode == groups ]]; then
    bash infra/groups-check.sh "$url"
  fi
}
verify_route "$previous"
if [[ $target != "$previous" ]]; then
  service update-traffic --update-tags="$tag=$target"
  generation=$((generation+1))
  verify_route "$previous"
  candidate=$(jq -er --arg tag "$tag" --arg rev "$target" '.status.traffic[] | select(.tag==$tag and .revisionName==$rev) | .url' <<<"$current")
  if ! probe "$candidate" || ! bash infra/public-check.sh "$candidate"; then
    verify_route "$previous"
    service update-traffic --remove-tags="$tag"
    die "$mode probe failed. Traffic remains on $previous. Provisioned resources remain active."
  fi
  verify_route "$previous"
  service update-traffic --to-revisions="$target=100" --remove-tags="$tag"
  generation=$((generation+1))
fi
verify_route "$target"
if ! probe "$url" || ! bash infra/public-check.sh "$url"; then
  [[ $target != "$previous" ]] || die "Live $mode probe failed. No new revision to roll back."
  verify_route "$target"
  service update-traffic --to-revisions="$previous=100"
  generation=$((generation+1))
  verify_route "$previous"
  die "Restored $previous. Inspect logs. Provisioned resources remain active."
fi
verify_route "$target"
echo "Verified $mode on $target at $url. Previous revision was $previous."
