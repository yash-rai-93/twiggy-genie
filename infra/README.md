# One-time Cloud Shell installation and continuous delivery

Use a **fresh, billing-enabled project** dedicated to Twiggy Genie. The project ID, billing link and parent organization are chosen in Google Cloud Console. The installer discovers the numeric project and billing IDs. A public deployment can incur charges for requests, storage, monitoring, authentication and Vertex AI. Budget notifications do not cap spending.

## Install

Use [Google Cloud Shell](https://shell.cloud.google.com/) with permission to enable services, administer project IAM, service accounts, custom roles, federation, databases, keys, Cloud Run, storage, secrets and monitoring. Budget creation needs the corresponding billing permissions. Organization policies can block a public service, Identity Platform, key creation or workload identity federation. Sign in to GitHub as a maintainer of `yash-rai-93/twiggy-genie` with Actions variable access.

From a reviewed checkout of this repository, run the following in Cloud Shell. Replace the example project ID with the new one.

```bash
bash infra/setup.sh YOUR_PROJECT_ID
```

For a Git checkout, HEAD must match the requested commit and the tree must be clean. For an archive, download from the repository’s codeload URL pinned to the reviewed full commit SHA. Verify its SHA-256 checksum against the one supplied with the installer before extracting into an empty directory. Pass the full Git commit SHA to setup as the second argument. The installer cannot establish the provenance of an extracted tree on its own. Run from the repository root. The installer uses Linux x86_64 Cloud Shell, Docker, GitHub CLI and a checksum-verified Terraform 1.12.2. It downloads a pinned GitHub CLI if missing. Review the email, currency and budget prompts. Use a whole monthly amount in the actual billing currency or 0 to skip creation of a budget on the first installation. Type the project ID to proceed. If prompted to authorize GitHub CLI, use the device flow in your own browser. Never send the code or a key to anyone. A new CLI login uses a temporary profile deleted on exit. Revoke the GitHub CLI authorization afterward if you do not otherwise use it.

Defaults are public HTTPS in Mumbai, email/password sign-in, Gemini 3.5 Flash Lite through the global Vertex endpoint, and scale from zero to five instances. Set `GENIE_MODEL=rules` to avoid model calls. Set `TWIGGY_PUBLIC=false` before the first run for a private installation, which skips public health checks and uptime alerts. A private URL cannot be submitted as the live demo. Keep the same options on subsequent infrastructure runs.

1. The [installer](setup.sh) checks the account, billing link, repository and branch. It enables bootstrap APIs and creates a private, versioned Cloud Storage bucket for Terraform state. Only the bootstrap identity needs this access. State may contain confidential configuration, including the Identity Toolkit web key. Keep it private.
2. Terraform first enables APIs and creates the regional Artifact Registry. [The build script](publish.sh) fetches the verified dataset, builds a Linux image, pushes it and resolves its immutable digest. The installer then runs the complete Terraform plan and applies it.
3. [Terraform](terraform) provisions the application, runtime and delivery identities, private catalogue storage, Firestore Native with token TTL, browser-deny rules, Identity Platform email sign-in and a restricted Identity Toolkit API key in Secret Manager. Cloud Run uses its service identity for Firestore and Vertex AI. Logs go to Cloud Logging. Public installations include a five-minute HTTPS monitor and email alerts. Optional project-filtered monthly alerts apply before credits at 50%, 80% and 100%.
4. The installer archives the verified catalogue privately, checks public health and writes a single non-secret repository variable, `TWIGGY_GCP`. Check the notification email, public URL and first workflow run. The previous manual `deploy.sh` and Cloud Build recipe are separate alternatives. Do not use their provisioning or release paths on the Terraform-managed project.

## Releases

[The delivery workflow](../.github/workflows/gcp.yml) starts on pushes to `main`, including merged PRs, once the variable exists. Before merging this workflow, the initial Cloud Shell deployment can run but GitHub cannot start delivery. No GitHub or GCP secrets are checked in.

The reusable quality job tests the app without a cloud identity. The release job uses a short-lived GitHub OIDC token. Google checks the repository and owner IDs, repository name, workflow path, event and main ref. The delivery account can push to the dedicated registry and update this Cloud Run service using its runtime identity. Anyone able to alter trusted code on main could ship code running under that identity. Protect main, review workflow changes and keep the cross-session SHA review process.

[Release](release.sh) skips superseded commits, deploys a no-traffic candidate, checks readiness, tests the tagged public URL and promotes the exact revision. Unverifiable GitHub responses stop the release. Pre-promotion failures trigger candidate tag cleanup. A failed public health check after promotion restores the previous revision. Health checks establish availability only. Verify sign-in, MCP and live model behavior separately. Run `EVAL_URL=https://YOUR-SERVICE.run.app npm run eval` from a prepared Cloud workspace for hosted measurements. This can generate charges. The private variant uses Cloud Run readiness without a public HTTP probe.

**Rollback** opens from GitHub Actions → Twiggy delivery → Run workflow on main. Supply a known good full Cloud Run revision name from the previous deployment log. With an empty input the workflow retests and deploys the current main commit. Rollback changes traffic only. The next main release can advance it again.

### Verify the published image

After a healthy new rollout the workflow passes the published digest to [a separate scan job](scan-image.sh). The job checks the pinned Grype archive, refreshes its vulnerability database and uses the existing delivery identity to pull the linux/amd64 image by digest. Docker may report an index ID when a build includes provenance. The job uses Docker API 1.48 or newer to save only linux/amd64, hashes the single image configuration in that archive and checks it against the Grype report. It does not run the image. No additional IAM grant is required. Superseded releases, failed deployments and traffic-only rollbacks produce no scan request.

Check **Verify published image after rollout** for the digest, image ID, scanner version, database timestamp and match counts. A mismatch, tool error or high or critical finding fails the job and makes the overall workflow red. The release may already be serving. The scan never changes traffic. Hold sign-off and inspect the release log before deciding on rollback. For a transient scan error rerun just the failed job. A full rerun could redeploy. During an urgent rollback, cancel a still-running scan after confirming the release job finished so the workflow concurrency slot is free.

To investigate findings privately, use an authorized Docker client to pull the logged digest with `--platform linux/amd64`. Run `docker image save --platform linux/amd64 -o image.tar DOCKER_ID` with the logged Docker ID, then `grype docker-archive:image.tar`. Keep the archive private. Compare scanner version and database date. Review findings in context and keep full package reports private.

## Maintenance and recovery

- Routine app releases require no Cloud Shell session. Terraform changes to IAM, costs, databases and service configuration remain separate from the delivery identity. Review the changes and rerun setup with the same project and options. Terraform preserves the CD-managed image and traffic. Review the plan separately before intentional resource replacements.
- If bootstrap stops, fix the reported permission, policy or quota error and rerun in the same project. Partial resources may already be billable. Keep the state bucket. If the initial deployment succeeded but the variable update failed, restore GitHub variable access and rerun. Avoid initializing a second Terraform state or manually creating duplicate resources.
- To pause delivery, disable the GitHub workflow. To revoke cloud trust, disable the `github` provider in the `twiggy-actions` workload identity pool. Deleting the repository variable alone is insufficient for access revocation.
- Cloud Run and Firestore have deletion protection. Token TTL does not remove profiles or orders. Plan data retention and service shutdown after judging.

## Offline verification

```bash
terraform -chdir=infra/terraform init -backend=false -lockfile=readonly
terraform -chdir=infra/terraform fmt -recursive -check
terraform -chdir=infra/terraform validate
terraform -chdir=infra/terraform test
shellcheck infra/{setup,publish,release}.sh
python3 infra/tests/test_delivery.py
```

These tests use a mocked Terraform provider and isolated command stubs. Live IAM, billing and deployment require a real project.

### Recover an existing install after a public health check 404

If Terraform finished and the catalogue uploaded but the old public /healthz check returned 404, run `bash infra/finish-setup.sh YOUR_PROJECT_ID` in Cloud Shell. It verifies the public homepage, corrects the matching uptime check and sets and verifies the non-secret GitHub Actions variable. It does not deploy a revision. The container startup probe still uses /healthz internally. Public release checks instead verify the Twiggy homepage.

## Optional Memorystore · off by default

The Redis feature was implemented in [#36](https://github.com/yash-rai-93/twiggy-genie/issues/36). The default `redis_enabled = false` creates no additional APIs, network, service, secret, alert or Cloud Run attachment. The app continues to work without Redis.

For offline validation use the backend-free init, fmt, validate and test commands above. The [mock plans](terraform/tests/redis.tftest.hcl) exercise both settings without using project credentials. They are separate from real provisioning.

Before activating, get approval for continuous Memorystore charges, networking, logging and alerting. A must review an existing-state Terraform plan with redis_enabled set to true. Verify the two private ranges do not overlap, the region supports the chosen tier and Redis version, the Cloud Run service agent has subnet access, and no existing resource is replaced. Do not use the automatic setup script to preview changes. Do not point the delivery identity at Terraform state.

The opt-in design creates a dedicated custom VPC, a 10.70.0.0/24 Cloud Run subnet, Direct VPC egress for private addresses only and direct private peering to a 1 GiB Standard HA Redis 7.2 instance using 10.70.1.0/29. No public listener, NAT gateway or VPC connector is added. TLS uses the returned CA bundle and port. Secret Manager supplies the AUTH password to the runtime identity via a versioned reference. The provider still holds the source AUTH attribute in Terraform state. Restrict both current and historical state access. Rotate the secret version and refresh the CA bundle through reviewed releases when necessary.

After an authorized rollout, confirm shared quotas across replicas, menu isolation, Redis window logs, memory and fallback alert delivery. Verify the active Cloud Run revision actually carries the intended configuration. Terraform preserves delivery-managed traffic. For application rollback use the known-good previous revision and verify service health. Keep redis_enabled consistent on later plans. Switching it off after installation requests deletion and is guarded by lifecycle protection. Retiring paid resources requires a separate reviewed teardown after traffic has moved. See [Redis design](../REDIS_DESIGN.md).

### Enable Redis on the existing production stack (#38)

Wait for the [backend](https://github.com/yash-rai-93/twiggy-genie/pull/39) and rollout code to reach main and finish delivery. Run during a quiet window without other deployments, from a clean, reviewed checkout in Google Cloud Shell. Use a project operator with access to the original state, billing configuration, networking, Memorystore, service enablement, Secret Manager, monitoring and Cloud Run.

```bash
bash infra/enable-redis.sh twiggy-genie-12
```

The script uses the original GCS backend, sets `redis_enabled=true`, and preserves the original model, alert email, currency and budget. It shows the plan, rejects unexpected resources and replacements, then asks for the project ID. A new 1 GiB Standard HA instance stays billable even when Cloud Run scales to zero. Check the [Mumbai rate](https://cloud.google.com/memorystore/docs/redis/pricing) and any networking costs before applying.

The serving revision must have 100% pinned traffic. Terraform reuses the CD image and allows Cloud Run to assign the new revision name. The delivery account receives network use on the dedicated subnet only. A temporary tag checks the authenticated Redis connection before promotion. A failed candidate retains old traffic. A failed live probe restores the previous revision. No customer records are required. Rerun the same script after resolving a partial installation. Rollback of traffic does not remove paid resources. If an interruption leaves a tag, inspect the serving revision before removing only the redischeck tag.

After promotion verify `GET /api/readiness` returns `{"redis":"ready"}`, then check `redis-window` logs for shared increments and menu hits. The usual main workflow automatically checks Redis on future public candidate and live deployments when REDIS_HOST is configured. Explicit revision rollback remains available even if Redis is down. No Terraform permissions are granted to GitHub Actions.

### Activate shared tables and city weather (#66)

After delivery of the group UI and Open-Meteo adapter, wait for all deployments to finish. As the original operator, run the following from the reviewed checkout in Cloud Shell. Keep other service changes paused until completion.

```bash
bash infra/enable-groups.sh twiggy-genie-12
```

Use the standard Cloud Shell Docker CLI and a project operator with Artifact Registry read access. When Cloud Run reports a platform digest instead of the service index, the script uses a temporary Docker configuration to check the unique Linux amd64 manifest against the immutable index in the project repository. No image layers are downloaded. Resolve a digest mismatch before retrying.

Review the plan before typing the project ID. The first activation should report one addition, one in-place update and zero deletions. Identity Platform must be unchanged. The configuration explicitly preserves its disabled multi-tenant and phone sign-in defaults. If the guard rejects a plan, inspect the changed resource names without sharing raw state or plan JSON.

Only Firestore TTL on `groups.expires` and the two Cloud Run environment flags are expected. The script reads the existing Terraform backend, retains the image, Redis choice, dashboard, alerts and budget, and rejects unrelated resource changes. It requires a single pinned revision. TTL creation can take several minutes. The script checks for ACTIVE expiry before routing any traffic. It verifies guest access, creates and reads an empty table on the tagged candidate and the public service, and signs out. No checkout occurs. A failed candidate stays off traffic. A failed public check restores the previous revision if the service still matches the rollout. Rerun after addressing a failed check. Inspect any interrupted groupscheck tag before removing it. Traffic rollback leaves Terraform changes in place. Inspect the service template before resuming CD.

Firestore usage including TTL deletes can incur charges. Access ends after two hours even if deletion takes longer. Keep `group_orders_enabled=true` and `open_meteo_enabled=true` on future Terraform runs. To disable shared tables set `group_orders_enabled=false` and `retain_group_ttl=true` to preserve cleanup. GitHub image updates preserve these settings.

Use the [Open-Meteo free endpoint](https://open-meteo.com/en/terms) only for non-commercial use with attribution. Five warm instances refreshing six cities every 15 minutes would make up to 2,880 calls per day. Timeouts and transport failures allow a new request after five minutes (up to 8,640 attempts a day for five warm instances). Instance churn can raise usage. HTTP 429 retains the full 15-minute backoff. See the [weather status header](../API_SPEC.md) on the suggestion response for diagnostics. Monitor against provider limits and review licensing before commercial use. No key or device coordinates are required. An unavailable provider yields a warning and mealtime suggestions. Only a fresh observation counts as weather verification.

## Activate GPT-5.4 on twiggy-genie-12

Wait for the reviewed #88 backend to be serving 100% of traffic. From its verified source root in an interactive Google Cloud Shell, run `bash infra/enable-gpt.sh`. The operator needs Cloud Run read, Firestore data access, Secret Manager create, version access and secret IAM permissions. No API key goes into GitHub, the command line, Terraform, Cloud Run environment variables or the report. Use a dedicated OpenAI API project with Responses access, separate billing and data sharing disabled. Confirm its pricing and privacy settings before entering the key at the hidden prompt. Live food text can contain personal information despite filtering. The provider's own retention policy still applies with storage disabled.

The script checks the service and revision, installs locked production dependencies and verifies the corpus. It creates the labelled secret `twiggy-gpt54` only if absent, grants secret-level access to the runtime account, and stages a numeric version. This secret and the Firestore controls are owner-managed outside Terraform. CD preserves them. Staging verifies runtime access without spending live credits. The approved readiness run uses that exact key once from Cloud Shell against the fixed synthetic corpus. The one-time reservation persists even after interruption or failure. Investigate the provider usage and obtain a new allowance before another paid attempt. Never clear counters to retry.

Live GPT extraction shares USD 5 per UTC day across all replicas. Each attempted call reserves USD 0.025, so 200 attempts exhaust the daily allowance. Subsequent requests use local rules until midnight UTC. The separate one-time readiness gate allows 35 attempts (USD 0.875 reserved).

The script prints aggregate results. A failed test leaves Gemini active. A successful test switches eligible requests to GPT after rechecking the revision and rolls back on failed status verification. An unchanged passed receipt allows reactivation without another paid run. A different key version needs a fresh review and allowance. For rollback run `bash infra/enable-gpt.sh disable` from the same source. It restores Gemini for new requests and preserves the budget. Revoke a compromised key directly at OpenAI. Disabling does not cancel in-flight calls.

Check `/api/readiness` and Cloud Logging for `jsonPayload.event="gpt-extraction"`. Verify an eligible food request reports the pinned model. Counts and list-price estimates exclude account-wide activity, tax and provider adjustments. Compare to OpenAI usage. The optional dashboard filters change on a separate Terraform apply.
