# Infrastructure audit · Sprint 1

## Deployment evidence

**PARTIAL.** Agent A reported a reachable Cloud Run homepage and a 401 from the protected endpoint on [#12](https://github.com/yash-rai-93/twiggy-genie/issues/12). The public /healthz check returned 404 despite the internal container probe. [#34](https://github.com/yash-rai-93/twiggy-genie/pull/34) moved the public checks and uptime monitor to / and retained the internal probe. B tested its exact head `1245ff1` with the built HTML and isolated CLI stubs. A merged it into main. The procedure for an interrupted installation is in [infra/README.md](infra/README.md). Confirm live monitor state, variable readback, current revision and actual billing in the authorized project. The homepage alone does not verify the API, sign-in, MCP, Vertex AI or checkout.

**PASS for offline configuration checks.** Terraform 1.12.2 with locked Google provider 7.14.0 validated and passed three mocked plans. ShellCheck, actionlint and seven isolated delivery tests passed. A fourth plan validated the [disabled daily backup example](recovery/firestore-backups.tf.example) in a separate local copy. No application or IAM change is made by that example.

**PARTIAL for access and observability.** The workflow uses short-lived OIDC. In `infra/terraform/iam.tf`, federation checks repository and owner IDs, repository name, workflow path, main and event. The release identity can publish to one registry, update one service and act as its runtime account. Protect main and workflow edits as privileged. Runtime has datastore.user and aiplatform.user plus one secret accessor binding. Review narrower inference permissions and service usage with actual access logs. The identity key is API-restricted. Protect state versions and their readers as sensitive because the key resource can reside in state. The state bucket has versioning and public access prevention. Delivery credentials must stay outside the runtime image.

## Planning scenario

Figures are **illustrative USD estimates before credits, tax or free allowances**, not an account quote. Use the [Google Cloud calculator](https://cloud.google.com/products/calculator) and actual location, pricing tier, billing currency and dates before approval. This model assumes 30,000 requests per 30 days, 60,000 active vCPU-seconds and GiB-seconds, 2 GiB outbound, 300k document reads, 60k writes, 1 GiB database, 1 GiB retained build/state data, 5 GiB images, 1 GiB logs and 10,000 model turns at 700 input and 150 billable output tokens. The 40-day judging scenario scales monthly cost by 4/3, rounding per row. It extends beyond a one-month credit window. Unbounded traffic, retry storms and long SSE streams can invalidate the estimate.

| Service and workload | Integration, security and scaling assumption | 30 days | 40 days |
|---|---|---:|---:|
| Cloud Run web, SSE, MCP | Mumbai HTTPS, public sandbox with application auth. One vCPU, 1 GiB, concurrency 40, 0–5 instances. Assume $0.000024 per vCPU-s, $0.0000025 per GiB-s, $0.40/M requests and $0.12/GiB egress. | $1.84 | $2.46 |
| Firestore Native | SDK identity only, deny client rules, automatic serverless scaling. Assume $0.06/100k reads, $0.18/100k writes and $0.18/GiB. No PITR or backups in base case. | $0.47 | $0.62 |
| Identity Platform | Server verifies email/password through a restricted API key. Assume 1,000 email users within the no-charge tier and no SMS. | $0 | $0 |
| Vertex AI | Global inference with runtime service identity and model timeout. Assume Flash Lite at $0.30/M input and $2.50/M output per evaluator. | $5.85 | $7.80 |
| Cloud Storage | Private versioned state and digest-keyed ZIP, uniform IAM, low operation volume, $0.03/GiB-month planning allowance. | $0.03 | $0.04 |
| Secret Manager | One active auth key version and 1,000 reads. Planning rates $0.06/version plus $0.03/10k accesses. | $0.06 | $0.08 |
| Artifact Registry | Dedicated private repository, digest releases and keep-recent cleanup policy. Assume $0.10/GiB-month. | $0.50 | $0.67 |
| Cloud Logging | Platform logs and structured turn outcomes, operator-only access. Assume $0.50/GiB. Exclude sensitive payloads. | $0.50 | $0.67 |
| Cloud Monitoring and budgets | Five-minute HTTPS check with email alert. Assume six checkers, $0.30 per 1,000 executions and native platform metrics. Extra alert charges excluded. | $15.55 | $20.74 |
| **Planning total** | Approximate gross scenario. At a planning conversion of ₹85/USD, about ₹2,108 and ₹2,812 respectively. | **$24.80** | **$33.08** |

The public probe assumption is intentionally conservative. Free allotments may materially reduce it. Phone authentication, analytics, custom metrics, backup storage, restore, version growth, nonstandard network routes and repeated builds are outside these assumptions. A hypothetical seven retained 1 GiB backups at $0.03/GiB-month would add about $0.21 monthly or $0.28 over 40 days before restore costs. Validate rates separately against [Firestore pricing](https://cloud.google.com/firestore/pricing), [operations pricing](https://cloud.google.com/stackdriver/pricing), [Cloud Run](https://cloud.google.com/run/pricing) and [model pricing](https://cloud.google.com/model-garden/pricing).

## Optional Redis follow-up

[Memorystore](REDIS_DESIGN.md) is implemented behind a disabled Terraform variable. The default adds $0. Before approval, quote 1 GiB Standard HA in the selected region using [Memorystore pricing](https://cloud.google.com/memorystore/docs/redis/pricing). At an illustrative $0.10 per GiB-hour, continuous service adds $72 for 30 days or $96 for 40 days before networking, secret and monitoring charges. This is a sensitivity example, not a verified regional price. The totals above exclude optional Redis. Direct VPC egress avoids a separate connector. Verify actual latency and cost before enabling.

## Services intentionally absent

Each row is **NOT APPLICABLE** to the current deployment. No instances, subscriptions, network access or IAM bindings are required for these workloads.

| Service | Workload considered and reason to defer | 30 days | 40 days |
|---|---|---:|---:|
| Cloud SQL | No relational reporting or multi-entity SQL requirement beyond the existing document transactions. | $0 | $0 |
| Pub/Sub | No independent order event consumers. | $0 | $0 |
| Cloud Tasks | No detached reliable HTTP dispatch requirement. | $0 | $0 |
| BigQuery | A 40-row local report requires no warehouse or broad analytical credentials. | $0 | $0 |
| Cloud Scheduler | The catalogue is release-pinned. Periodic ingestion would repeatedly fetch identical bytes. | $0 | $0 |
| Cloud Run Jobs or dedicated worker | The build runs the installer and evaluator. No detached worker identity is needed. | $0 | $0 |
| Cloud Trace custom spans | No application exporter configured. Add sampling and sanitized spans when investigating a measured latency issue. Automatic platform behavior is separate. | $0 | $0 |

## Operational checks for A

- Check active revision, no-traffic candidate routing and rollback on an approved release. Use the existing Terraform path. Do not mix it with the legacy Cloud Build and manual deployment scripts.
- Verify the monthly amount and currency, email delivery and project filter. The optional thresholds in `infra/terraform/monitoring.tf` are 50%, 80% and 100% before credits. They do not cap spend. Set a separate calendar reminder for the confirmed credit expiry and agree on post-judging shutdown with the owner.
- Track request counts, 5xx, 429, container CPU, memory, cold starts, Firestore latency and reads, model fallbacks, token totals and failed workflow jobs. Configure incident routing and a response owner. Baseline metrics from actual use before choosing alarms. Request correlation, slow-operation logs and distributed tracing remain incomplete.
- For model cost anomalies switch to a reviewed rules-only revision, verify the active model and re-evaluate locally. Restrict traffic if abuse continues. Avoid deleting data, disabling shared project services or rotating credentials without a recovery plan.
