# Event contracts

## catalogue.install.v1

One JSON line per installer invocation to stdout on success or stderr on handled failure. Consumers inspect the process exit code first. These are diagnostic events with no durable delivery guarantee. They do not trigger purchases or cloud jobs.

| Field | Contract |
|---|---|
| event | Literal catalogue.install.v1 |
| status | installed, unchanged or failed |
| schema | Integer 1, the pinned source schema |
| sha256 | Expected lowercase 64-character archive digest. A failed event does not attest to the received bytes. |
| at | UTC ISO 8601 emission time |
| duration_ms | Nonnegative elapsed milliseconds including writer wait |
| counts | Successful runs only. Object with restaurants, dishes and intents row counts |
| stage, error | Failure only. Bounded operation name and exception class, without messages or raw records |

The manifest is the local completion record. It contains schema, source, sha256, installed_at, counts and files (JSON filename to SHA-256). A replay keys on schema and digest, verifies every file and retains installed_at when unchanged. Unknown schema versions require explicit review. Add optional fields compatibly. Version incompatible changes with a new event name.

## Interactive streams

A owns the wire formats in [API_SPEC.md](API_SPEC.md) and `packages/contracts/index.ts`. Authenticated POST chat sends trace (tool and summary), text fragments and a final reply or failure. Order status SSE sends a user-owned order on change or a safe failure. These streams can disconnect and have no durable offsets. Refetch state and reconcile by order ID and cart version. Never interpret a replayed fragment as consent.

## Future external events · inactive

If a real delivery or notification consumer appears, place an immutable order.placed.v1 record in the same Firestore transaction as the order. Proposed fields are event_id (stable per order and event type), order_id, occurred_at (UTC), schema (1) and trace_id. No profile or token. Validate both schema and producer identity, deduplicate by event_id, acknowledge after a durable effect and preserve the ID during replay. Adoption requires A's contract review. No such topic, dispatcher or consumer runs today.
