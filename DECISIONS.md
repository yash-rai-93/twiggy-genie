# Decisions
- Use a shared typed TypeScript contract for all eight tools. Enforce diet, allergen, budget and profile checks in commerce code.
- One restaurant per cart. Use the supplied open flag, centroid for missing coordinates and 20 km/h travel.
- Use a five-minute single-use preview. Above ₹2,000 exchange it for a second preview before ordering.
- Keep Codex Cloud for development and GCP for deployment. Require a SHA-specific cross-session review for the shared GitHub login.
- Interpret a known dish query before applying location and budget limits. A restaurant name alone cannot turn a missing dish into a match. Explicit query_scope supports venue searches.
- Bind affirmative chat input to the current view's preview ID. Compare the full cart snapshot by dish ID before consuming it so map key ordering does not affect consent.
- Read ten orders for state and chat context. Read one per tracking or cancellation request. Other operations skip order history.
- Keep strict completion separate from safety. A safe refusal of an unavailable combination still misses the strict task.
- Provision from Google Cloud Shell once with Terraform. Keep administrative state outside Git and grant GitHub Actions a separate federated identity for routine releases. Review infrastructure changes separately.
- Test main before promotion, apply an immutable image digest, check the no-traffic revision and restore the previous revision on a failed live check. Use the manual workflow for rollback.

## Sprint 1 · reliability (#31, #32)

- Commit each guest or evaluation account and hashed credential in one create-only batch. Use one Firestore transaction for a signed-in user's first profile and session. Firebase Authentication is external. If signup succeeded but the commit outcome is unknown, sign in to recover the profile. Do not automatically replay signup or cart writes. Firestore may rerun pure transaction callbacks on contention, up to three attempts.
- Keep the existing 24-hour token lifetime and enforce expiry on reads even before Firestore TTL runs. Do not delete guest or evaluation accounts automatically. The existing schema lacks a reliable account classification, a guest can mint a longer-lived MCP credential, and deleting a user leaves nested orders behind. Before cleanup, classify new accounts, inventory old records read-only, account for all active credentials, agree to an order retention window, then validate a bounded recursive purge in an isolated restore. Preserve unknown accounts.
- Defer paid recovery features. Estimate monthly PITR cost from average database GiB multiplied by the regional PITR GiB-month rate. Seven daily backups also incur retained snapshot storage, and restores incur per-GiB fees. Budget for any extra restored database. Get measured storage and the current Mumbai prices before enabling either. See [recovery steps](MIGRATION_PLAN.md).
- Limit each internal MCP connection and operation to 15 seconds, retain the 10-second Identity Toolkit and Gemini deadlines and let the Firestore SDK own RPC cancellation. A timed-out HTTP client cannot prove that a write failed. Cloud Run shutdown stops new admissions and gives existing connections eight seconds to drain. Cloud logs use route templates, generated IDs, status and duration only for request telemetry.

## Registered personalisation (#82, #83)

- Keep name and optional birthday private to the signed-in account. Collect only month and day. Use a persisted completion or dismissal decision so onboarding can be skipped across devices.
- Keep soft taste preferences outside the ordering profile. Only rank already eligible suggestions. Never infer relaxed allergies, dietary rules, spending limits or order consent from a preference.
- Save the two kinds of settings atomically when edited together. A stale client must review a changed basket before resetting it. Legacy PUT requests cannot discard a registered active cart. No new GCP services or data migration job are required.

## #88 — Activate a reviewed extraction provider independently of CD

Keep Gemini as the deploy-time baseline. Use a Firestore switch plus matching readiness receipt for the exact GPT snapshot and numeric secret version. A transaction reserves USD 0.025 per attempted call across instances before sending text. At the assumed standard rates of USD 2.50 and 15 per million tokens this allows 7,000 input and 500 output tokens. The request has a fixed schema and at most 512 bytes of text. Test its maximum escaped size whenever the schema changes. Never retry or refund unknown outcomes. Limit live extraction to USD 5 per UTC day across all replicas (200 reservations). Keep the one-time synthetic gate separate at 35 reservations (USD 0.875 within the USD 1 allowance). These are conservative application limits, not provider billing guarantees. Revisit before any model or price change.

## Alternative ranking (#90)

Use a minimum relevance score of four. A shared named ingredient adds eight points, rice family five, a matching meal family or serving style four and a matching cuisine two for a named dish. Sweet requests can only match sweet options. A time or price priority on a flexible handheld request may compare a different savoury meal, labelled explicitly. The existing quality order uses price, time, ratings, spice and delivered history. Its fractional contribution and favourite cuisine bonus break close decisions. Group by base dish to avoid three sizes of the same item.

A missing match never authorises a purchase. Keep selection and checkout separate. An expired selection, changed price, changed preferences or a concurrent basket update requires a new choice. Shared tables and atomic meal quotes retain their separate consent mechanisms.
