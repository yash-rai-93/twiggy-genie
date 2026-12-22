# Asynchronous processing decision

**Keep the modular monolith.** One request produces a user-visible reply or a single transaction. The only independent batch is the verified catalogue install. No durable external side effect currently needs dispatch. Optional Redis serves quotas and public menu reads only. No queue, Scheduler, worker deployment or event table is enabled.

| Workload | Status and current boundary | Trigger to revisit |
|---|---|---|
| Catalogue | PASS. Build-time batch in `scripts/data.py`, serialized per workspace. The CI job fails on validation. `infra/publish.sh` completes ingestion before building. | A regular upstream feed requiring refresh independently of releases would justify a scheduled Cloud Run Job with the same digest gate. |
| Chat | PARTIAL. `apps/server/app.ts` streams while the agent requests bounded extraction and HTTP MCP calls. The answer is needed immediately. An interrupted turn is reconciled against persisted state. | Move long, detached reports to a worker only if users can leave and retrieve results. Never retry a purchase as background work. |
| Checkout | PASS for the tested transaction. The caller supplies a fresh confirmation and persistence precedes the reply. An aborted callback preserves the prior state in both stores. | A real merchant handoff or notification would create a second durable side effect. Use the outbox below before adding it. |
| Tracking | PARTIAL. `packages/commerce/index.ts:current` derives status from UTC elapsed time. SSE reads every three seconds until terminal or disconnect. No delayed job per transition. | Measure active streams, reads and connection duration before considering fan-out. A 90-second open stream can generate roughly 31 polls including the first. |
| Analytics | PASS for the scoped offline evaluation. A CLI generates a local JSON report, outside request handling. | A history of many immutable releases and recurring cross-run queries would justify a curated analytics store. |

## Transport choices if requirements change

- **Cloud Tasks** suits one authenticated HTTP worker for scheduled, throttled delivery. Use an OIDC invoker scoped to a private worker. Bound queue dispatch and worker concurrency against downstream capacity. Acknowledge with 2xx after persistence. Retry transient responses with bounded exponential backoff. Persist exhausted work in an application failure ledger with operator replay. No native Pub/Sub-style dead-letter topic is assumed.
- **Pub/Sub** suits independent fulfillment and analytics consumers of the same event. Use one subscription per consumer, publisher and subscriber identities with minimal roles, validation, bounded outstanding work, acknowledgment deadline extension, retry policy and a monitored dead-letter topic. Route invalid schema versions to quarantine. Acknowledge only after durable handling.
- **BullMQ** would require persistent Redis and a long-running worker with retry, stalled-job handling and operational ownership. Do not mix durable jobs with the disposable quota and menu instance. Celery adds a separate runtime for a TypeScript service. Neither is selected.

## Future outbox and replay

If events become necessary, create the order and [versioned event](EVENT_SCHEMAS.md) in one Firestore transaction. Never invoke network services in a replayable callback. A dispatcher leases a bounded page of pending records, sends one transport per workload and records completion. Lease expiry recovers worker death. A crash between send and mark can duplicate delivery. The consumer must atomically deduplicate by event ID with the effect or pass the same key to a downstream idempotent API. An unknown external outcome requires reconciliation before retry.

Track oldest pending age, pending and failed counts, attempts, first-to-last latency, handler duration, expired leases and dead letters. Stop dispatch if the downstream service saturates. Preserve event ID during replay and record operator, reason and timestamp. Test duplicate delivery, worker death before and after effect, malformed versions, retry exhaustion and replay before enabling any producer. Queue reliability metrics and integration tests are **NOT APPLICABLE** to this release.
