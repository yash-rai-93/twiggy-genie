# Firestore audit · Sprint 1

The hosted design uses Firestore Native through the Firebase Admin SDK in `apps/server/store.ts`. A process-local store supports development. There is no SQL database or ORM. The [test report](TESTING_REPORT.md) separates application-level evidence from managed-service guarantees.

## Integrity and boundaries

| Status | Document path and invariant | Evidence and residual risk |
|---|---|---|
| PASS | users/{uid} owns profile, cart map, version and consent. | `packages/commerce/index.ts:edit` checks the resulting cart before assignment. The new concurrent version test commits exactly one write in both stores. An account never specifies its own UID in a tool call. |
| PASS | users/{uid}/orders/{order_id} has a create-only immutable snapshot and separate cancellation update. | `Store.run` creates new order documents and updates only the status of loaded orders. The history test reads 11 orders across the recent window, including prior cancellation, and rejects unrelated accounts. The new rollback test preserves cart, consent and order history after a thrown callback. |
| PARTIAL | tokens/{digest} stores scope, UID and Firestore expiry. | Server checks expiry independently of asynchronous TTL. Login/logout and token scope are tested. The account and first token use separate calls and guest retention is unresolved, tracked in [#32](https://github.com/yash-rai-93/twiggy-genie/issues/32). Browser rules deny all direct reads and writes. No live rule enforcement test was performed. |
| PARTIAL | Firestore has no application-enforced relational constraints on arbitrary administrative writes. | Zod validates inputs and tool responses. The Admin SDK reads documents via TypeScript assertions. Validate legacy documents before migrations. Guard required fields, order document ID equality and legal status enum before widening readers. Avoid a breaking required field on mixed releases. |
| PASS | Restaurant and dish IDs are immutable snapshot keys. | The offline data suite checks ID coverage, parent counts and types. Monetary values remain integer INR. Snapshot duplication preserves the actual quote when a future menu changes. No live joins or cross-collection foreign keys are required. |

Placement time, chat lease and confirmation deadlines use UTC epoch milliseconds. Token expiry uses Firestore timestamps. The simulated status is derived on read. A new clock or timezone rule would require boundary tests near 10, 25, 50 and 90 seconds. Avoid soft-delete flags on every document. Retention requires a reviewed policy, especially for nested order documents which do not disappear when a parent is removed. Do not delete abandoned profiles on the basis of token expiry alone.

## Access paths and resource limits

| Path | Status and cost model | Action |
|---|---|---|
| User and token lookup | PASS. Direct document IDs, including digested tokens. No collection scan. The state endpoint reads auth plus the account and one recent query. | Keep ID reads. Limit any future collection-group export to explicit operator tooling. |
| Recent history | PASS for functional behavior. `orderBy("placed_at","desc").limit(10)` uses one subcollection query, up to ten order documents, no per-item calls. | Single-field descending index is sufficient for the current query. Newest-first cursor pagination would use timestamp and document ID as a deterministic boundary. |
| Tracking and cancellation | PASS for the tested selection. Fetch a scoped order by ID and update only cancellation. | SSE repeats reads every three seconds. This poll cost grows with concurrent open clients. Measure before changing transport. |
| Index costs | PARTIAL. No compound filtering or join exists. Cart and snapshot maps can cause unused single-field index fanout. | Obtain production Query Explain and billed read/write metrics on representative authorized traffic. Evaluate exemptions for never-queried large fields and TTL after checking dependencies. No speculative composite indexes. |
| Transaction duration | PARTIAL. Callbacks are synchronous and network-free. SDK transactions permit retry. Read-only mode is used for non-writes. | Preserve callback purity. Contention on a single account can exhaust retries. Measure aborted operations and latency by operation class. No live contention test or managed Query Explain was performed. |
| Connection handling | PARTIAL. One Store per app uses the reused Admin app and SDK-managed Firestore channels. No new connection per dish or SQL pool to tune. | Up to five Cloud Run instances at configured concurrency 40 imply 200 nominal concurrent requests plus internal loopback work. This is a configuration envelope, not measured capacity. Set upstream deadlines and review active RPC, retries, stream count, RSS and error rates before increasing scaling. |

Relational DDL, SELECT *, SQL execution plans, SQL injection, SQL isolation levels, explicit SQL pool sizes and row deadlock detection are **NOT APPLICABLE**. The emulator benchmark measures application transaction paths. It cannot determine production index selectivity, RPC quotas or tail latency. Recovery remains **PARTIAL**. See [migration and recovery](MIGRATION_PLAN.md).
