# Cloud Run release runbook

GCP setup is deferred. The image has been built and smoke-tested in Codex Cloud with simulated data and memory storage. The following actions affect a real project and can incur costs. Run them only for the authorized deployment.

## Before provisioning

- Use the reviewed, clean integrated commit in Codex Cloud. Complete the [workspace setup](../DEVELOPMENT.md) and resolve the release blockers in [TASKS.md](../TASKS.md).
- Select a dedicated, billing-enabled project. Confirm the INR budget, Firebase setup, Mumbai region, model availability, build permissions, eligibility for public Cloud Run access and the intended retention period. Verify the build identity can read build inputs, write logs and push to Artifact Registry.
- Authenticate the deploying identity through a short-lived session. Keep credentials outside the checkout. Export `GOOGLE_CLOUD_PROJECT` and the INR `BILLING_ACCOUNT` in that session. Check the active account and project before making changes.

## Provision once

```bash
bash infra/deploy.sh bootstrap
bash infra/deploy.sh budget
```

Bootstrap enables APIs, creates the runtime identity and regional resources, and sets token TTL. It grants the service Firestore and Vertex AI access plus access to the specific Firebase web key secret. The budget command requests ₹5,000 in pre-credit alert thresholds at 50%, 80% and 100%. Verify the recipient settings. Budget alerts do not stop spending.

Add Firebase to the same project, enable Email/Password sign-in, register the web app and add its API key as an enabled version of `firebase-web-api-key` in Secret Manager. Ensure it can call Identity Toolkit. Deploy the [deny-all browser rules](../firestore.rules) to the dedicated database using `npx firebase deploy --only firestore:rules --project "$GOOGLE_CLOUD_PROJECT"`. The Admin SDK uses the runtime service account. Check that the rules deny unauthenticated reads and writes.

## Release and verify

```bash
bash infra/deploy.sh release
bash infra/deploy.sh monitor
```

Release runs the build and tests, archives the checksum-verified dataset privately, builds a commit-tagged image with Cloud Build, then deploys to Cloud Run with public HTTPS access. It configures zero to five instances, 1 GiB memory, concurrency 40 and a five-minute timeout. The authenticated commerce endpoints still require application tokens. The service uses Firestore and requests Gemini extraction. No payment or delivery integrations are active.

Release invokes `bash infra/deploy.sh verify`, which checks health, runs all evaluation rows over HTTPS and copies the report to private Cloud Storage. Inspect model names, fallbacks, cost, unsafe results and all failed cases. A successful exit alone does not certify the score. Verify signup, tracking and Inspector separately, then record the public URL, deployed revision and measured results. The monitor command creates a five-minute HTTPS uptime check. Configure notifications and verify traffic, errors, latency, model usage and billing through the hosting window ending 31 January 2027. Expiring tokens do not delete profiles, orders or reports. Agree on data cleanup after judging.

## Rollback

Record the last healthy revision before release. On a regression route traffic back, confirm health and rerun verification. Traffic rollback leaves Firestore data intact.

```bash
REVISION="<last-healthy-revision>" bash infra/deploy.sh rollback
bash infra/deploy.sh verify
```

If the first release fails, keep its URL out of the submission, restrict access and investigate service logs before retrying.
