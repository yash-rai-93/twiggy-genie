#!/usr/bin/env bash
# Run in Google Cloud Shell from an extracted, reviewed copy of the repository.
set -euo pipefail
set +x
umask 077
cd "$(dirname "$0")/.."
die() { echo "$*" >&2; exit 1; }
repo=yash-rai-93/twiggy-genie
PROJECT=${1:?Usage: bash infra/setup.sh PROJECT_ID [COMMIT_SHA]}
REGION=asia-south1
RELEASE=${2:-$(git rev-parse HEAD)}
export PROJECT REGION RELEASE
[[ $PROJECT =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]] || die 'Invalid project ID.'
[[ $RELEASE =~ ^[a-f0-9]{40}([a-f0-9]{24})?$ ]] || die 'Invalid commit.'
if [[ -e .git ]]; then
  head=$(git rev-parse --verify HEAD)
  [[ $head == "$RELEASE" ]] || die 'The requested SHA does not match this checkout.'
  changes=$(git status --porcelain --untracked-files=all)
  [[ -z $changes ]] || die 'Use a clean checkout of the reviewed release.'
fi
[[ $(uname -sm) == 'Linux x86_64' ]] || die 'Use Google Cloud Shell on Linux x86_64.'
for tool in jq curl docker gcloud unzip tar sha256sum python3; do
  command -v "$tool" >/dev/null || die "Missing $tool."
done
docker info >/dev/null 2>&1 || die 'Start the Cloud Shell Docker daemon first.'
export CLOUDSDK_CORE_PROJECT="$PROJECT"
email=$(gcloud auth list --filter=status:ACTIVE --format='value(account)')
[[ $email == *@* ]] || die 'Authorize your Google Cloud Shell session first.'
number=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
[[ $number =~ ^[0-9]{6,20}$ ]] || die 'Project unavailable.'
billing=$(gcloud billing projects describe "$PROJECT" --format=json)
account=$(jq -er 'select(.billingEnabled == true) | .billingAccountName | split("/")[-1]' <<<"$billing") ||
  die 'Link the project to a billing account first.'
[[ $account =~ ^[0-9A-Z-]+$ ]] || die 'Missing billing account ID.'
state="gs://twiggy-tf-${number}"
export TF_IN_AUTOMATION=1 TF_INPUT=0
export TF_VAR_project_id="$PROJECT" TF_VAR_project_number="$number" TF_VAR_region="$REGION"
export TF_VAR_billing_account="$account" TF_VAR_model="${GENIE_MODEL:-gemini-3.5-flash-lite}"
export TF_VAR_public="${TWIGGY_PUBLIC:-true}"
[[ $TF_VAR_public == true || $TF_VAR_public == false ]] || die 'Use TWIGGY_PUBLIC=true or false.'
echo "Dedicated project $PROJECT ($number), $REGION, account $email."
echo "Creates a protected Firestore database, email/password auth, secrets, storage,"
echo "monitoring, a Cloud Run service and automatic GitHub delivery from $repo main."
echo "Public HTTPS: $TF_VAR_public. Model: $TF_VAR_model. Actual usage can incur charges."
echo 'Use a new dedicated project. No existing Terraform state from another stack is supported.'
read -rp "Alert email [$email]: " alert
export TF_VAR_alert_email="${alert:-$email}"
[[ $TF_VAR_alert_email == *@*.* ]] || die 'Invalid alert address.'
read -rp 'Billing currency [INR]: ' currency
export TF_VAR_currency="${currency:-INR}"
[[ $TF_VAR_currency =~ ^[A-Z]{3}$ ]] || die 'Enter your billing currency code.'
read -rp 'Monthly alert amount in whole units (0 skips budget creation) [5000]: ' amount
export TF_VAR_budget="${amount:-5000}"
[[ $TF_VAR_budget =~ ^[0-9]+$ ]] || die 'Use a whole number.'
echo "Budget alerts at 50%, 80%, 100% do not stop spending. Target: $TF_VAR_budget $TF_VAR_currency."
read -rp "To authorize provisioning and deployment, type $PROJECT: " answer
[[ $answer == "$PROJECT" ]] || die 'Cancelled before provisioning.'

temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
export PATH="$temp:$PATH"
download() {
  curl -fsSL --retry 3 --proto '=https' "$1" -o "$temp/$2"
  echo "$3  $temp/$2" | sha256sum -c -
}
download https://releases.hashicorp.com/terraform/1.12.2/terraform_1.12.2_linux_amd64.zip terraform.zip 1eaed12ca41fcfe094da3d76a7e9aa0639ad3409c43be0103ee9f5a1ff4b7437
unzip -oq "$temp/terraform.zip" terraform -d "$temp"
if ! command -v gh >/dev/null; then
  download https://github.com/cli/cli/releases/download/v2.74.2/gh_2.74.2_linux_amd64.tar.gz gh.tar.gz c421091ae5800390e6aef1f50bfda59cc1d4f2ef2200bcd4e1a662c05c28c444
  tar -xzf "$temp/gh.tar.gz" -C "$temp" --strip-components=2 gh_2.74.2_linux_amd64/bin/gh
fi
# Use a temporary CLI profile for the single, non-secret Actions variable.
if ! gh auth status --hostname github.com >/dev/null 2>&1; then
  export GH_CONFIG_DIR="$temp/gh-profile" GH_BROWSER=echo
  echo 'Authorize GitHub CLI in your own browser for repository variable setup.'
  gh auth login --hostname github.com --git-protocol https --web --insecure-storage
fi
gh api "repos/$repo" | jq -e '.id == 1506668000 and .owner.id == 132800857 and .default_branch == "main" and .permissions.push' >/dev/null ||
  die "Check write access and default branch on $repo."
gh api "repos/$repo/actions/variables" --silent || die 'GitHub Actions variable access required.'
gh api "repos/$repo/commits/$RELEASE" --silent || die "Commit missing on $repo."

gcloud services enable serviceusage.googleapis.com storage.googleapis.com cloudresourcemanager.googleapis.com --project="$PROJECT"
if ! gcloud storage buckets describe "$state" >/dev/null 2>&1; then
  gcloud storage buckets create "$state" --location="$REGION" --uniform-bucket-level-access --public-access-prevention --project="$PROJECT"
fi
gcloud storage buckets describe "$state" --raw --format=json |
  jq -e --arg n "$number" '(.projectNumber|tostring)==$n and .iamConfiguration.uniformBucketLevelAccess.enabled and .iamConfiguration.publicAccessPrevention=="enforced"' >/dev/null ||
  die 'Refusing Terraform state storage without matching ownership and private bucket settings.'
gcloud storage buckets update "$state" --versioning
tf() {
  local token
  token=$(gcloud auth print-access-token)
  GOOGLE_OAUTH_ACCESS_TOKEN="$token" terraform -chdir=infra/terraform "$@"
}
tf init -reconfigure -lockfile=readonly -backend-config="bucket=${state#gs://}" -backend-config=prefix=twiggy/v1
tf validate
# Keep enabled stacks enabled. Only the dedicated upgrade can opt in.
export TF_VAR_redis_enabled=false
# A new service needs an image before Cloud Run can accept the full plan.
if ! image=$(tf output -raw initial_image 2>/dev/null) || [[ $image != *@sha256:* ]]; then
  tf apply -auto-approve -lock-timeout=120s -target=google_artifact_registry_repository.images
  image=$(bash infra/publish.sh)
else
  resources=$(tf state list)
  if grep -q '^google_project_service.redis\[' <<<"$resources"; then
    export TF_VAR_redis_enabled=true
  fi
fi
export TF_VAR_image="$image"
tf apply -auto-approve -lock-timeout=120s
python3 scripts/data.py
archive=.data/twiggy-v1.zip
gcloud storage cp --no-clobber "$archive" "gs://$(tf output -raw private_bucket)/catalogue/$(sha256sum "$archive" | cut -d' ' -f1).zip"
url=$(tf output -raw url)
if [[ $TF_VAR_public == true ]]; then
  bash infra/public-check.sh "$url"
fi
config=$(tf output -raw github_config)
gh variable set TWIGGY_GCP --repo "$repo" --body "$config"
echo "Cloud Run URL: $url"
echo "GitHub delivery configured for https://github.com/$repo/actions/workflows/gcp.yml"
if ! gh api "repos/$repo/contents/.github/workflows/gcp.yml?ref=main" --silent 2>/dev/null; then
  echo 'CD starts when the reviewed gcp.yml workflow reaches main.'
fi
echo 'No credential needs to be pasted into chat. Check your notification email.'
