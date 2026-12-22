# Cache decision

**No module uses Redis.** A managed always-on instance plus private networking would add cost and an outage path to a low-volume, scale-to-zero service. The benchmark in [TESTING_REPORT.md](TESTING_REPORT.md) measures local requests only. It does not justify a network cache.

| Workload | Status and decision |
|---|---|
| Catalogue | PASS for the existing bounded lookup. `packages/catalogue/index.ts` builds ID maps and city centroids once from the verified files. Tests check every open venue. The invalidation boundary is image replacement. Keep the image digest and catalogue digest together. |
| Search | PARTIAL. `packages/commerce/index.ts:search` scans 120 venues and up to 3,000 rows. Results depend on city, profile, allergens, coordinates and other filters. Profile-specific shared caching risks stale eligibility. Profile CPU before adding a per-city immutable index. |
| Sessions and temporary state | PASS for tested isolation, replay and versioning. Firestore is authoritative for token expiration, chat lease, cart version and confirmation. Never cache a positive authorization, consent, order or mutable profile. |
| Rate limiting | PARTIAL. The 31st local guest call returns 429. The current process counters reset on instance replacement and differ across replicas. Measure abuse and aggregate cost first. A coarse edge rule and a per-account allowance can address different risks. |
| Distributed locks and queues | NOT APPLICABLE. Firestore already serializes writes. The batch lock protects local files. There is no detached event consumer. |

If measured demand justifies shared counters, evaluate a private, authenticated, TLS-enabled Memorystore configuration in the service region against a gateway quota. Include network, capacity and failover cost. Use one bounded client per instance, timeouts, jittered backoff and no unbounded command buffering. Use opaque, rotating pseudonymous keys such as `twiggy:v1:limit:<route>:<bucket>:<id>` with atomic increment and expiration at window end plus skew. Isolate counters from evictable data. Keep conservative local throttles and pause paid inference on quota uncertainty. Checkout correctness must remain independent of the cache.

A future immutable public-menu cache could use `twiggy:v1:menu:<digest>:<restaurant>`, a short jittered TTL and version changes for invalidation. Reject invalid IDs before lookup, collapse concurrent fills, cap memory and fall back to the immutable catalogue on misses or outages. Never cache raw descriptions. Establish hit ratio, memory, evictions, connection errors, request latency and origin load alerts. Test hit, expiry, invalidation, stampede, outage and recovery before adoption. No cache availability or throughput result is claimed here.
