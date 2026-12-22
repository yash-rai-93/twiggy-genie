# Catalogue evidence for #7

Run `npm run data` followed by `python3 -OB scripts/catalogue_profile.py`. The [checked profile](benchmarks/catalogue-v1.json) is an aggregate snapshot. The integration suite compares it with a fresh computation. Only a reviewed dataset change should update the expected profile.

## Lineage and quality

The India AI Open Round 2 v1 archive is the sole input. The [installer](scripts/data.py) pins its URL and SHA-256, validates archive structure and schemas, reconciles CSV and JSON, then publishes the three original JSON tables with a manifest. The [profile](scripts/catalogue_profile.py) checks the installed bytes against the ZIP, manifest schema, hashes, source and counts. It performs another CSV comparison keyed by ID. Run with a completed installation and no concurrent writers.

| Check | Observed result |
|---|---|
| Table integrity | 120 restaurants and 3,000 dishes. All 3,120 CSV rows agree. No duplicate IDs, missing required values or orphan dishes. Exactly 25 dishes per parent. |
| Availability and coverage | 20 restaurants per city across six cities. Nine closed. The 40 intent IDs contain 13 distinct request texts. Coverage spans six cities, 22 vegetarian, 12 nonvegetarian and six Jain profiles. No eggetarian profile in the supplied set. |
| Distribution | Prices ₹92–706, median ₹277. Prep 10–30 minutes, median 18. Using inclusive quartiles and 1.5 times the interquartile range, 121 price rows and zero prep times lie beyond the fences. Preserve real catalogue values, including high totals for consent tests. |
| Drift | The archive README lists spice 1–5 but 430 entries have zero. The validator permits 0–5. Price bands observed are 1–3 although the README allows 4. Revisit the validator before adopting another batch. |
| Untrusted data | Eight identified restaurant descriptions are covered by the conversation tests. No raw descriptions enter the public menu. Fixture counts describe a reviewed snapshot and do not detect new injection patterns. |

## Use and recovery

The organizer directs entrants to seed the contest commerce API and evaluate the supplied cases. The archive has no separate redistribution or training licence. Keep raw files, private text, credentials, signed-in data and model prompts out of Git. Confirm rights before reuse beyond the submission. No training takes place. Gemini receives the normalized request text for extraction, which can itself contain sensitive details. Use synthetic examples only. Neither saved profiles nor raw restaurant descriptions are explicitly added to the model context. Persist only aggregate and redacted case measurements.

For a failed build, stop publication, rerun installation from the verified cache and compare the profile before release. A bad cache requires retrieval of the same pinned bytes. Never repoint a running process at a partially refreshed directory. The [offline recovery tests](tests/catalogue_batch.py) exercise corruption, rollback, duplicate writers and malformed batches. Runtime accounts and orders use a separate [recovery plan](MIGRATION_PLAN.md).
