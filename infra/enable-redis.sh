#!/usr/bin/env bash
# One-time owner operation on an existing public deployment. Keep CD idle.
set -euo pipefail
set +x
umask 077
cd "$(dirname "$0")/.."
die() { echo "$*" >&2; exit 1; }
project=${1:?Usage: bash infra/enable-redis.sh PROJECT_ID}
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
tf show -json | jq -e --arg p "$project" --arg n "$number" '
  .values as $v | ($v.outputs.github_config.value | fromjson) as $g |
  select($g.project==$p and $g.public and $g.region=="asia-south1") |
  ($v.root_module.resources | map({key:.address,value:.values}) | from_entries) as $r |
  $r["google_billing_budget.monthly[0]"].amount[0].specified_amount[0] as $budget |
  $r["google_cloud_run_v2_service.app"] as $app |
  select($app.name=="twiggy-genie" and $app.project==$p and $app.location==$g.region) |
  {project_id:$p,project_number:$n,region:$g.region,public:true,redis_enabled:true,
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
jq -e --arg prev "$previous" '
  (.spec.traffic | length)==1 and .spec.traffic[0].revisionName==$prev and
  (.spec.traffic[0].latestRevision!=true) and .status.latestReadyRevisionName==.status.latestCreatedRevisionName and
  (.status.latestReadyRevisionName==$prev or any(.spec.template.spec.containers[0].env[]; .name=="REDIS_HOST"))
' <<<"$before" >/dev/null || die 'Wait for a stable, pinned release with no candidate tags.'
curl -fsS --max-time 30 "$url/api/readiness" |
  jq -e '.redis=="disabled" or .redis=="ready"' >/dev/null ||
  die 'Deploy the reviewed backend with readiness support first.'
tf plan -input=false -lock-timeout=120s -var-file="$temp/stack.tfvars.json" -out="$temp/redis.tfplan"
tf show -json "$temp/redis.tfplan" | jq -e -f infra/redis-plan.jq >/dev/null ||
  die 'Plan contains a deletion, replacement or unexpected change. No apply.'
echo "Private 1 GiB Standard HA Memorystore in $region runs continuously and incurs charges."
echo 'Check the plan above. Keep GitHub deployments paused until this finishes.'
read -rp "Type $project to apply and promote the verified revision: " answer
[[ $answer == "$project" ]] || die 'Cancelled before apply.'
generation=$(jq -er '.metadata.generation' <<<"$before")
[[ $(describe | jq -er '.metadata.generation') == "$generation" ]] || die 'Deployment changed. Replan.'
tf apply -input=false -lock-timeout=120s "$temp/redis.tfplan"
after=$(describe)
target=$(jq -er 'select(.status.latestReadyRevisionName==.status.latestCreatedRevisionName)
  | select(any(.spec.template.spec.containers[0].env[]; .name=="REDIS_HOST"))
  | .status.latestReadyRevisionName' <<<"$after")
[[ $target == twiggy-genie-* && $(active <<<"$after") == "$previous" ]] || die 'Unexpected traffic. Check Cloud Run.'
if [[ $target != "$previous" ]]; then
  service update-traffic --update-tags="redischeck=$target"
  trap 'service update-traffic --remove-tags=redischeck || true; rm -rf -- "$temp"' EXIT
  candidate=$(describe | jq -er --arg rev "$target" '.status.traffic[] | select(.tag=="redischeck" and .revisionName==$rev) | .url')
  bash infra/redis-check.sh "$candidate" || die "Redis probe failed. Traffic remains on $previous. Provisioned Redis remains billable."
  current=$(describe)
  [[ $(active <<<"$current") == "$previous" && $(jq -er '.status.latestReadyRevisionName' <<<"$current") == "$target" ]] ||
    die 'Release changed during probe. Check traffic.'
  service update-traffic --to-revisions="$target=100" --remove-tags=redischeck
  trap 'rm -rf -- "$temp"' EXIT
fi
if ! bash infra/redis-check.sh "$url" || ! bash infra/public-check.sh "$url"; then
  service update-traffic --to-revisions="$previous=100"
  die "Restored $previous. Inspect Redis logs. Redis remains billable."
fi
[[ $(describe | active) == "$target" ]] || die 'Traffic moved. Inspect Cloud Run.'
echo "Verified Redis on $target at $url. Previous revision was $previous."
