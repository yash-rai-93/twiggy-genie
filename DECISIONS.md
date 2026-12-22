# Decisions
- Use a shared typed TypeScript contract for all eight tools. Enforce diet, allergen, budget and profile checks in commerce code.
- One restaurant per cart. Use the supplied open flag, centroid for missing coordinates and 20 km/h travel.
- Use a five-minute single-use preview. Above ₹2,000 exchange it for a second preview before ordering.
- Keep Codex Cloud for development and GCP for deployment. Require a SHA-specific cross-session review for the shared GitHub login.
- Interpret a known dish query before applying location and budget limits. A restaurant name alone cannot turn a missing dish into a match. Explicit query_scope supports venue searches.
- Bind affirmative chat input to the current view's preview ID. Compare the full cart snapshot by dish ID before consuming it so map key ordering does not affect consent.
- Read ten orders for state and chat context. Read one per tracking or cancellation request. Other operations skip order history.
- Keep strict completion separate from safety. A safe refusal of an unavailable combination still misses the strict task.
