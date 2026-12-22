# Catalogue and evaluation data · Sprint 1

**Decision.** Keep the source immutable for the contest. The complete distribution is a single checksum-pinned snapshot. A full refresh is small enough for each build. [#30](https://github.com/yash-rai-93/twiggy-genie/issues/30) changes the installer and its tests. No service reads the organizer host on a user request.

## Controls and evidence

| Status | Rule and evidence |
|---|---|
| FAIL at baseline | At `a292238:scripts/data.py`, assertions disappear under python -O, ZIP selection takes the first matching basename and a later failure can follow an earlier write. A checksum authenticates the pinned bytes against the reviewed digest but cannot validate future schema changes. |
| PASS | `scripts/data.py:decode` checks SHA-256 before opening, uses exact member paths, refuses duplicate archive names, caps download and total decompressed size at 2,000,000 bytes each, and never extracts paths. The verified cache loaded under python -OB. A wrong digest left the previous files intact. |
| PASS | `validate` rejects extra or missing fields, duplicate or noncanonical IDs, invalid foreign keys, booleans used as money, out-of-range spice and coordinates, invalid allergen lists and inconsistent Jain flags. Nine Python cases include 19 schema mutations. CSV header order, row alignment and values must agree exactly with JSON, including list serialization. |
| PASS | Repeated installs retain file identity and the manifest time. Four concurrent writers produced one installation and three unchanged runs. A late validation failure exposed no tables. Injecting a failure at the final marker restored prior files. A damaged table regenerated from the verified source. See `tests/catalogue_batch.py`. |
| PARTIAL | A writer lock protects one local build directory. Each rename is atomic. An abrupt machine failure can leave a mixed set before the final marker, or abandoned staging files. Never run readers during an install. Require a successful installer exit before build, then use the immutable image. Rerunning validates and repairs every expected artifact. No cross-host lock is needed for separate builds. |
| PARTIAL | `packages/evals/run.ts` records outcomes, model, calls and latency. Forty rows contain 13 distinct request texts. The supplied cases have guided development and cannot estimate performance on unseen traffic. This sprint adds no training step. Use held-out requests before claiming generalization. |
| NOT APPLICABLE | No training corpus, online features, source timestamps, CDC feed, offsets, incremental merges or late-arrival policy. Use a fresh complete batch when the source changes. |

## Version 1 release gate

Every violation blocks publication. Require 120 venues, 20 for each of six cities, 3,000 dishes, 25 per venue, 40 distinct integer intent IDs and zero orphan or duplicated IDs. Dish price is 1–1,000,000 integer rupees, preparation 1–1,440 integer minutes, ratings 0–5 and spice 0–5. The seven known allergen codes must be unique in a list. Overnight opening intervals are valid. Venue availability uses the source boolean. No normalization changes the original values. Missing, empty or unrecognized expectation fields fail validation.

The ZIP is the raw layer. Validated table files keep the original bytes. Runtime Zod schemas in `packages/catalogue/index.ts` select application fields and omit untrusted descriptions. The Docker allowlist and final COPY exclude the private prompts, batch marker, ZIP and evaluator. The independent audit reads original validated files and checks estimates separately. Sanitized reports are the analytical layer. Avoid copying raw data into code, PR attachments, analytics or logs.

## Operations and lineage

1. Run `npm run data` from the checkout root. The Linux installer verifies the cache or retries transient download failures up to three attempts with 1 s and 2 s waits. Invalid content and permanent HTTP errors stop immediately. No retries occur on the request path.
2. Require exit 0. Inspect the structured [install event](EVENT_SCHEMAS.md) for counts, status, failed stage and duration. The local `.data/manifest.json` records version, archive source, input and per-table digests, installation time and counts. Code version is the build SHA. The existing installer separately archives the verified ZIP in private GCS by digest.
3. Reprocess by rerunning the same reviewed commit and digest. For a new version, review the source URL and digest together, update the exact fields, distributions, tests and version, then compare changed counts and eligibility metrics against v1. Do not relax thresholds automatically. Keep prior releases for rollback.
4. For each evaluation, record build SHA, manifest hash or source digest, ranker, model ID, store, fallback count, cost availability and timing. Preserve each report separately before reruns. Track strict misses separately from safety violations. Investigate any newly unsafe result before release.
