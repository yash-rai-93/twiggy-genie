#!/usr/bin/env bash
# Repair the existing public Terraform install without applying a second plan.
set -euo pipefail
umask 077
project=${1:?Supply the existing project ID}
repo=yash-rai-93/twiggy-genie
region=asia-south1
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
[[ $number =~ ^[0-9]+$ ]] || exit 1
url=$(gcloud run services describe twiggy-genie --project="$project" --region="$region" --format='value(status.url)')
[[ $url == https://*.run.app ]] || exit 1
curl -fsS --max-time 45 "$url/" | grep -F '<title>Twiggy Genie' >/dev/null
echo "Verified $url"
check=$(gcloud monitoring uptime list-configs --project="$project" --format=json |
  jq -er --arg host "${url#https://}" '[.[] | select(.displayName=="Twiggy HTTPS health" and .monitoredResource.labels.host==$host)] | if length==1 then .[0].name else error("Expected one matching uptime check") end')
gcloud monitoring uptime update "${check##*/}" --path=/ --project="$project" --quiet
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
export PATH="$temp:$PATH"
if ! command -v gh >/dev/null; then
  curl -fsSL https://github.com/cli/cli/releases/download/v2.74.2/gh_2.74.2_linux_amd64.tar.gz -o "$temp/gh.tar.gz"
  echo "c421091ae5800390e6aef1f50bfda59cc1d4f2ef2200bcd4e1a662c05c28c444  $temp/gh.tar.gz" | sha256sum -c -
  tar -xzf "$temp/gh.tar.gz" -C "$temp" --strip-components=2 gh_2.74.2_linux_amd64/bin/gh
fi
if ! gh auth status --hostname github.com >/dev/null 2>&1; then
  export GH_CONFIG_DIR="$temp/gh-profile" GH_BROWSER=echo
  gh auth login --hostname github.com --git-protocol https --web --insecure-storage
fi
gh api "repos/$repo" --jq .id | grep -qx 1506668000
provider="projects/$number/locations/global/workloadIdentityPools/twiggy-actions/providers/github"
config=$(jq -cn --arg project "$project" --arg region "$region" --arg provider "$provider" \
  --arg account "twiggy-delivery@$project.iam.gserviceaccount.com" '{project:$project,region:$region,provider:$provider,account:$account,public:true}')
gh variable set TWIGGY_GCP --repo "$repo" --body "$config"
gh api "repos/$repo/actions/variables/TWIGGY_GCP" --jq .value | jq -e --argjson expected "$config" '. == $expected' >/dev/null
echo "GitHub delivery configured. Live app: $url"
