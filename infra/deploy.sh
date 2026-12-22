#!/usr/bin/env bash
# Run only from a reviewed release with an authorized identity in Codex Cloud.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PWD/.cache/google-cloud-sdk/bin:$PATH"
project="${GOOGLE_CLOUD_PROJECT:?Select the dedicated project with GOOGLE_CLOUD_PROJECT}"
region=asia-south1
service=twiggy-genie
runtime="twiggy-runtime@$project.iam.gserviceaccount.com"
repo="$region-docker.pkg.dev/$project/twiggy"
image="$repo/$service:$(git rev-parse --short=16 HEAD)"
export CLOUDSDK_CORE_PROJECT="$project"
if [[ -z "$(gcloud auth list --filter=status:ACTIVE --format='value(account)')" ]]; then
 echo 'Connect a Google Cloud identity in Codex Cloud first.' >&2
 exit 1
fi
gcloud projects describe "$project" --format='value(projectId)'
case "${1:-verify}" in
 bootstrap)
  gcloud services enable run.googleapis.com firestore.googleapis.com identitytoolkit.googleapis.com aiplatform.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com monitoring.googleapis.com logging.googleapis.com billingbudgets.googleapis.com
  gcloud artifacts repositories describe twiggy --location="$region" >/dev/null 2>&1 || gcloud artifacts repositories create twiggy --repository-format=docker --location="$region"
  gcloud iam service-accounts describe "$runtime" >/dev/null 2>&1 || gcloud iam service-accounts create twiggy-runtime
  for role in roles/datastore.user roles/aiplatform.user; do
    gcloud projects add-iam-policy-binding "$project" --member="serviceAccount:$runtime" --role="$role" --condition=None --quiet >/dev/null
  done
  gcloud firestore databases describe --database='(default)' >/dev/null 2>&1 || gcloud firestore databases create --database='(default)' --location="$region" --type=firestore-native
  gcloud firestore fields ttls update expires --collection-group=tokens --enable-ttl --async
  gcloud storage buckets describe "gs://$project-twiggy-private" >/dev/null 2>&1 || gcloud storage buckets create "gs://$project-twiggy-private" --location="$region" --uniform-bucket-level-access --public-access-prevention
  gcloud secrets describe firebase-web-api-key >/dev/null 2>&1 || gcloud secrets create firebase-web-api-key --replication-policy=automatic
  gcloud secrets add-iam-policy-binding firebase-web-api-key --member="serviceAccount:$runtime" --role=roles/secretmanager.secretAccessor >/dev/null
  echo 'Enable Firebase email/password sign-in and populate firebase-web-api-key in Secret Manager before release.'
  ;;
 budget)
  billing="${BILLING_ACCOUNT:?Set the INR billing account ID}"
  number=$(gcloud projects describe "$project" --format='value(projectNumber)')
  budget="Twiggy-$project"
  existing=$(gcloud billing budgets list --billing-account="$billing" --filter="displayName=$budget" --format='value(name)')
  if [[ -z "$existing" ]]; then
    gcloud billing budgets create --billing-account="$billing" --display-name="$budget" --budget-amount=5000INR --filter-projects="projects/$number" --credit-types-treatment=exclude-all-credits --threshold-rule=percent=0.5 --threshold-rule=percent=0.8 --threshold-rule=percent=1.0
  fi
  ;;
 release)
  test -z "$(git status --porcelain)" || { echo 'Use a clean release checkout'; exit 1; }
  gcloud secrets versions describe latest --secret=firebase-web-api-key --format='value(state)' | grep -q ENABLED
  npm run data
  npm run build
  npm test
  npm run e2e
  gcloud storage cp .data/twiggy-v1.zip "gs://$project-twiggy-private/catalogue/$(sha256sum .data/twiggy-v1.zip | cut -d' ' -f1).zip"
  gcloud builds submit . --region="$region" --config=infra/cloudbuild.yaml --substitutions="_IMAGE=$image"
  gcloud run deploy "$service" --region="$region" --image="$image" --service-account="$runtime" --allow-unauthenticated --port=8080 --min=0 --max=5 --memory=1Gi --cpu=1 --concurrency=40 --timeout=300s --set-env-vars="GOOGLE_CLOUD_PROJECT=$project,STORE=firestore,GENIE_MODEL=gemini-3.5-flash-lite,NODE_ENV=production" --set-secrets=FIREBASE_WEB_API_KEY=firebase-web-api-key:latest
  bash infra/deploy.sh verify
  ;;
 verify|monitor)
  url=$(gcloud run services describe "$service" --region="$region" --format='value(status.url)')
  curl --fail --silent --show-error --max-time 40 "$url/healthz"
  if [[ "${1:-verify}" == monitor ]]; then
   if [[ -z "$(gcloud monitoring uptime list-configs --filter="displayName=$service" --format='value(name)')" ]]; then
    gcloud monitoring uptime create "$service" --resource-type=uptime-url --resource-labels="host=${url#https://},project_id=$project" --protocol=https --port=443 --path=/healthz --period=5 --timeout=20 --validate-ssl=true
   fi
  else
   EVAL_URL="$url" npm run eval
   gcloud storage cp results/latest.json "gs://$project-twiggy-private/evals/$(git rev-parse HEAD).json"
  fi
  echo "$url"
  ;;
 rollback)
  gcloud run services update-traffic "$service" --region="$region" --to-revisions="${REVISION:?Supply the last healthy revision}=100"
  ;;
 *) echo 'Use bootstrap, budget, release, monitor, verify or rollback.'; exit 2;;
esac
