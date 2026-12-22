# Production checks

From the reviewed repository in Google Cloud Shell, run `python3 -B infra/check_operations.py twiggy-genie-12` after delivery settles. Use an operator authorized to read Cloud Run, project metadata, monitoring, billing linkage and budgets. The check makes GET requests. It does not enable services, change traffic or print credentials, recipient addresses or account IDs. Never paste an access token into GitHub.

A nonzero exit means a mismatch or incomplete access. Check the following before changing anything.

| Check | Expected configuration and response |
|---|---|
| traffic | Latest ready revision serves 100%. During deliberate rollback confirm the older serving revision against deployment history before resuming delivery. |
| capacity | Zero minimum, five maximum instances, concurrency 40, one CPU and 1 GiB per instance. This is a configuration check. Benchmark throughput separately. |
| redis_mode | Without REDIS_HOST the endpoint should say disabled. With it the endpoint must say ready. During fallback inspect redis-fallback and redis-window logs and preserve previous traffic until the candidate is verified. |
| https_alert | Match the service hostname to a five-minute TLS homepage check and an enabled policy targeting the operations email channel. Check the policy in the console and test email receipt separately. |
| redis_alerts | When configured, both memory and fallback policies must be enabled and linked to the channel. Review their filters and recent incidents. |
| budget | Monthly project budget above zero with credits excluded, 50%, 80% and 100% thresholds and the operations channel. Check the amount and currency with the billing owner. Skipping budget creation leaves this check false. |

An enabled policy does not prove email delivery. Run an authorized notification test and record receipt time without exposing the address. Use the rollback workflow in the deployment guide for a known regression. Never use a production outage as a test.

## Spend and availability

Before each release review gross costs by service and remaining credits through 31 January. Forecast the remaining days from recent daily spend, adjusting for changes in traffic and model usage. Estimate Gemini separately using observed input and output tokens and the current Vertex AI rates. Include idle Memorystore hours if provisioned, stored data, builds, registry, network and logging. Avoid double counting costs already included in the daily baseline. Budget alerts can lag and do not stop spending.

At 50% review trends, at 80% stop optional paid experiments and confirm remaining coverage, and at 100% escalate to the owner before further spend. Preserve judge access. Get authorization before changing service limits or retiring billable resources. Before credit expiry verify the billing plan, rollback revision and recovery access. After judging inventory retained state, database, secrets and snapshots before any cleanup.

## Live observability dashboard

The optional **Twiggy Genie · Live observability** dashboard is managed by the existing Terraform stack. It defaults to disabled. When the operator has deployment approval, set `observability_dashboard_enabled = true` in the reviewed variables for that stack. The plan should add one Cloud Monitoring dashboard and four Cloud Logging metrics. It should leave the Cloud Run service, billing settings, alert policies and Redis configuration unchanged.

After applying the reviewed plan, open Monitoring → Dashboards in the project and select **Twiggy Genie · Live observability**. Charts use only this project's Twiggy Genie service and its configured region, across all revisions.

| Chart | Source and interpretation |
|---|---|
| Traffic and HTTP errors | Cloud Run request counts, shown as per-minute rates over five minutes. The error panel splits 4xx and 5xx. Platform rejections before reaching the revision can be absent. |
| Request latency | p50, p95 and p99 of the Cloud Run request latency distribution over five minutes. It includes streaming request duration and excludes container startup. |
| Stream failures | Redacted HTTP request logs with a recorded stream error. Failures can occur after the response headers and overlap with HTTP errors. |
| Gemini usage | Logged Gemini replies by model and the sum of reported input and output tokens over five minutes. Token totals exclude missing usage and do not establish billed usage. |
| Rules fallback | Logged replies marked `rules-fallback`. Explicit local rules and local commands that do not call Gemini are excluded. |

Log-based metrics start collecting once created. Empty charts can occur during quiet periods, immediately after enabling the metrics or while samples are being ingested. The dashboard adds no application logging and extracts only model labels, token counts and event counts. Keep the dashboard and logs in the operator's GCP project.
