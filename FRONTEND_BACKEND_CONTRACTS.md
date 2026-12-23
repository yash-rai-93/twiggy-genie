# Frontend and backend dependencies

B owns these screens. A owns API contracts, storage, release and deployment verification. See [API_SPEC.md](API_SPEC.md) for schemas and authentication. The redesigned routes still need hosted verification. “Local” means a Chromium check with memory storage and rules. Existing deployed checks predate this interface.

| Page or action | Backend and contract | Owner and issue | UI and local verification | Open items |
|---|---|---|---|---|
| Home, walkthrough, how | Static, no API | B #42 | Implemented, no requests to /api during walkthrough | None for local demo |
| Evaluation | Frozen aggregate from #18 via tests/evidence-data.mjs | B #18 | Three metrics and case IDs, compare against reports before release | No hosted retest of later extraction |
| Order and startup | POST /api/auth/guest followed by GET /api/state, web bearer | A/B #6 | Local guest, deliberate retry using same token, invalid session recovery message | Recheck hosted quotas |
| Conversation and approval | POST /api/chat with SSE, confirmation ID only on current unexpired preview | A/B #9 #14 | Local previews, edits, lost response, single and double consent | Hosted model, private session rehearsal |
| Cart | GET /api/state and POST /api/cart with expected_version | A/B #6 | Existing contract, editable cart, total and preview. Desktop panel and mobile sheet | Verify hosted concurrent edit |
| Preferences | PUT /api/profile replaces settings and clears cart | A/B #16 | Local city persistence and large order case | Recheck hosted persistence |
| Order history | GET /api/state returns up to 10. GET /api/orders/:id/events for active order | A/B #16 | Local live status, cancellation, empty state | Only most recent active stream subscribed. No complete history claim |
| Older orders | Proposed GET /api/orders with bounded limit and opaque cursor | A requested [#54](https://github.com/yash-rai-93/twiggy-genie/issues/54) | Contract awaiting A. No control or mock data shipped | Test ownership, insertion during paging, failure recovery and emulators before wiring |
| Account | POST /api/auth/signup, login and logout | A/B #6 | Local registration, logout and login, guest cart separate | Recheck Firebase on approved deployment |
| Assistant connection | POST /api/token for /mcp | A/B #13 | Local credential issuance. Manual client setup | Verify external client after delivery |
| Voice | Browser speech APIs, optional and user initiated | B #20 | Reviewed voice requests omit confirmation IDs, carry source=voice and block cancellation | Device and browser permissions, language support |

Do not add a live analytics endpoint for two fixed evaluation reports. No job queue, new datastore or infrastructure dependency is needed for the screens in this PR.
