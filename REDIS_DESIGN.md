# Redis for rate limits and restaurant menus

**Implemented and disabled by default.** A single optional Memorystore instance serves two bounded workloads. Firestore owns tokens, profiles, cart state, chat leases, previews and orders. The validated menu in the deployed image is authoritative. There is no Redis queue, lock or session store.

## Request counters

[Express middleware](apps/server/app.ts) uses the [Redis adapter](packages/redis/index.ts) when configured. It keeps the existing IP grouping, standard rate headers and 429 response. Cloud Run trusts one proxy hop. Verify that topology before introducing another proxy. Limits are shared across all replicas using the same instance and AUTH secret.

| Scope | Limit per 60 seconds | Applies to |
|---|---:|---|
| network | 1,200 | API and MCP before authentication |
| eval | 100 | Evaluation profile creation |
| guest | 30 | Guest session creation |
| login | 15 | Combined registration and login |
| chat | 100 | Authenticated chat |

The application groups the planner’s local MCP calls separately per process. The direct peer and Host must match the service’s IPv4 loopback socket and no forwarded IP may be present. External MCP clients share the normal network scope. Network and endpoint checks both apply. These IP limits do not provide an account-level budget or a hard cloud spending cap.

- Counter keys use `twiggy:v1:limit:<scope>:<HMAC>`. The HMAC covers scope and normalized address or the internal bucket identifier. The AUTH secret stays out of the key. Password rotation changes the namespace of active counters.
- A single Redis script increments and sets the expiration on first use, repairs missing expiry, and returns the count and remaining TTL. A request never extends the window. No automatic replay of uncertain increments.
- Every process also counts local requests. When a Redis command fails, the warm local limiter still returns 429 at its threshold. New chat turns admitted during degradation select rule extraction before model invocation. Confirmation and cart checks still run. Local counters cannot observe other replicas and are not replayed when Redis returns. Failover, restart or replacement may lose recent counts. Assess the worst case against the configured maximum replica count.

## Public menu cache

The [MCP get_menu handler](packages/mcp-server/index.ts) validates the requested restaurant ID before Redis access. Cache-aside keys use `twiggy:v1:menu:<catalogue SHA-256>:<restaurant ID>`. They store sanitized public restaurant fields and ordered dish IDs. This avoids a full catalogue scan on a hit. An independently computed digest of each expected menu at initialization rejects altered membership or content. Unknown venues do not populate the cache.

1. Read outside the retryable Firestore transaction. Concurrent requests for one menu share an in-process promise.
2. On a miss, rebuild from the validated catalogue. SET NX permits one cold writer across instances. The other instances can build the same small list without waiting for a distributed lock. Invalid cached content is overwritten.
3. Each entry expires after 300–360 seconds. A catalogue change selects a new digest automatically. Bump the key schema for incompatible representations. No global flush is required.
4. For every caller, use the live account and canonical dish records to recompute diet, allergen flags, price eligibility and ETA. Validate the complete MCP response. Search results, descriptions, user coordinates, preferences, addresses and credentials are never cached.

Redis adds network latency to a small in-process catalogue. Measure hit ratio and end-to-end menu p95 before enabling it in a paid environment. The main scaling benefit is the shared quota. Menu performance improvement is unproven.

## Connection and failure behavior

One multiplexed @redis/client connection per app serves counters and menu reads. There is no connection per request. The offline queue is disabled, the pending command limit is 256 and the command deadline is 200 ms. A 600 ms connection timeout and an 800 ms authentication guard bound normal connection failures. Errors initiate an exponential cooldown starting at 250 ms, capped at 10 seconds plus up to 99 ms of jitter. A subsequent request probes the service. Redis is never required to pass the health check.

Cloud Run logs emit a redacted redis-fallback event on a new failure window and best-effort redis-window counters every active minute. For hit ratio, divide menu_hit by menu_hit + menu_miss + menu_invalid. Track menu_local, errors and limit_local separately. The Terraform plan includes a log-match alert with a 30-minute notification interval. A separate alert checks [memory usage ratio](https://docs.cloud.google.com/monitoring/api/metrics_gcp_p_z#redis/stats/memory/usage_ratio) above 80% on any node for five minutes. Watch rejected commands, connections and failovers. The noeviction policy protects active counters from cache eviction. Full memory can reject new writes, so investigate sustained memory growth or fallback immediately.

## Configuration and tests

- With REDIS_HOST absent, no connection is opened. Local runs retain per-process rate limiting and direct catalogue lookup.
- REDIS_HOST, REDIS_PORT, REDIS_PASSWORD and REDIS_CA are injected by the opt-in [Terraform configuration](infra/terraform/redis.tf). REDIS_CA is a PEM trust bundle. Production requires AUTH, TLS 1.2 or later and certificate verification. Only development on 127.0.0.1 permits plain TCP. Keep credentials out of command arguments, logs and files in Git.
- After setup, run `npm run test:redis` with a TLS-capable Redis 7 server binary and OpenSSL on PATH. The suite launches its own disposable loopback process with a random secret, disabled persistence and synthetic users. It exercises two app replicas, expiry, coalescing, content repair, user isolation, outages, reconnection, authentication, certificate checks and a stalled handshake. It requires no hosted endpoint or cloud identity.
- See [infrastructure instructions](infra/README.md) for the approval boundary. Cloud network reachability, CA rotation, failover and monitoring still need verification on an authorized deployment.
