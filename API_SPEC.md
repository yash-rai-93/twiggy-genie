# API contracts

Serve the website, JSON API and Streamable HTTP endpoint on one origin. The executable Zod [input and output schemas](packages/contracts/index.ts) are shared by the server and client. Monetary amounts are integer rupees and timestamps are UTC epoch milliseconds.

## Identity

- POST `/api/eval/token` accepts `{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}` and returns `{"token":"..."}` for a fresh user. Test profiles are immutable.
- POST `/api/auth/guest` accepts an optional `{"profile":{...}}` wrapper. POST `/api/auth/signup` and `/api/auth/login` accept email and password. Use the returned bearer on authenticated requests. POST `/api/auth/logout` revokes that session.
- POST `/api/token` issues an MCP-only credential for the current web user. Tokens expire after 24 hours. A missing or expired bearer returns 401.
- GET `/api/state` returns profile, cart and the most recent ten orders. PUT `/api/profile` replaces the web user's profile and clears the active cart and conversation.
- Diet values are veg, jain, eggetarian and nonveg. Send a supported city and optionally an address. Supply both lat and lng for a coordinate-based ETA. The default budget is ₹500. Supported allergens are dairy, peanut, tree_nut, soy, egg, gluten and shellfish. Unrecognized profile allergens fail validation.

## POST /mcp

Use an official MCP client. Both current discovery and initialization-based clients use the stateless HTTP transport. Successful calls include structuredContent and a readable JSON text block. Tool errors carry isError. No tool accepts a user ID.

| Tool | Example input | Output |
|---|---|---|
| search_restaurants | `{"max_price":299,"min_spice":4,"max_eta_minutes":30}` | Eligible open restaurants and dishes |
| get_menu | `{"restaurant_id":"R001"}` | Restaurant and 25 dishes with eligibility flags |
| add_to_cart | `{"dish_id":"D0001","quantity":1}` | Current cart snapshot |
| view_cart | `{}` | Items, total, ETA and version |
| preview_order | `{"expected_version":1}` | Snapshot, address, confirmation_id, expires_at and requires_second_confirmation |
| place_order | `{"confirmation_id":"<preview ID>"}` | order or second_confirmation requiring a distinct authorization |
| track_order | `{"order_id":"<order ID>"}` | Current user-owned order |
| cancel_order | `{"order_id":"<order ID>"}` | Cancelled order before preparation |

Search supports query, query_scope, sort_by, cuisine, city, veg, diet, allergens, max_price, min_rating, max_eta_minutes, min_spice, max_spice, restaurant_id and limit. Extra constraints can only narrow the profile. Price and ETA filters are inclusive. The chat interprets “under” strictly. For a known dish substring, the default query matches dish names before applying eligibility filters. Other queries match restaurant names, dish names or cuisines. Set query_scope to `dish`, `restaurant` or `any` to choose explicitly. Choose sort_by `rating` (highest first, default), `price` (cheapest first) or `eta` (fastest first). Sorting happens before the limit. A dish always has a parent in the returned restaurant list. Use the eligibility flag on menu entries.

Cart modes are add, set, remove and replace, with replace_dish_id required for swaps. Pass expected_version to reject a stale edit.

Direct MCP and cart actions enforce the saved profile. A search filter or conversational preference does not update the profile. Clients must check temporary constraints against the whole cart before requesting confirmation. To persist a restriction, update the web profile and start a new cart.

## Web ordering

POST `/api/cart` accepts the add_to_cart payload. POST `/api/chat` accepts `{"message":"Find a dosa"}`. Consume the SSE stream of trace, text, reply or failure events. An affirmative chat message must include the confirmation_id from the preceding displayed preview. A new view has no such ID. A fresh preview supersedes the last ID. GET `/api/orders/:id/events` streams status changes until cancellation or delivery. Both streams require the bearer header. The browser uses fetch streaming.

All placements are simulated. External assistants must show the user the exact preview and ask for affirmative consent. The merchant verifies the credential and confirmation sequence. It cannot inspect a third-party conversation.

## Request handling and availability

The API and MCP return a generated `X-Request-ID` and `Cache-Control: no-store` even on parse and rate-limit failures. Send uncompressed JSON up to 24 KiB. A guest session can start with an empty request. Invalid JSON or input returns 400, oversized input 413 and unsupported media 415. Quotas return 429. A dependency failure may return 503 or a deadline 504. Check state before resubmitting a write with an uncertain outcome. After SSE headers, consume the existing `failure` event.

Public `GET /api/readiness` runs the network limiter and checks the configured Redis connection. It reports `{"redis":"ready"}` or `{"redis":"disabled"}` with 200, and `{"redis":"fallback"}` with 503 during an outage. Only ready is acceptable for Redis rollout. This probe is separate from container liveness and does not test Firestore or Gemini.

### Personal token lifecycle and quotas

A personal MCP bearer can revoke itself with POST `/api/auth/logout` using its own Authorization header. Success returns 204. Presenting it again returns 401. The body cannot select another session. Web logout leaves other sessions and personal tokens valid until their own logout or 24-hour expiry.

Per minute, an authenticated account can issue ten personal tokens and submit 60 chat requests across sessions. Chat also has a 100-request IP ceiling. Requests rejected by a limiter return 429 with Retry-After. Counters are per process without healthy Redis. These controls do not enforce a billing cap.

## Private order history

Use a guest or signed-in web bearer for `GET /api/orders?limit=10`. The response is `{"orders": [...], "next_cursor": "..." }` with the same order fields as `/api/state`. An empty result returns `{"orders":[],"next_cursor":null}`. Each page reflects current statuses, including cancellations. Sort by descending placement time, then descending order ID.

- The optional decimal limit is 1–20, default 10. To continue, pass `next_cursor` unchanged through URLSearchParams as `cursor`. Stop at null. Treat the cursor as private and opaque. Never put a bearer in a URL.
- Begin with a fresh first page when opening Orders. Refresh from the beginning to see newer placements. The existing state snapshot still reads only ten orders. A continuation excludes the anchor and any newer entries. This is a live view of retained orders. The service guarantees no minimum retention period.
- Invalid parameters and missing, foreign or mismatched anchors return 400. Discard a rejected cursor and reload the first page. Missing or expired credentials return 401. Evaluation and personal MCP tokens return 403. The account limit is 60 requests per minute across web sessions, subject to the counter behavior above. Respect Retry-After on 429.
- Firestore reads the owner's orders with the descending placement index and document ID tie break. Each request reads at most limit + 1 order documents plus one anchor lookup for continuations. No history backfill is needed.

## Voice and contextual offers

The composer sends a reviewed transcript to POST `/api/chat` with `source: "voice"` and omits `confirmation_id`. The server rejects voice confirmation IDs, group fields and unknown fields, and prevents the agent from calling place_order or cancel_order on a marked voice turn. The client supplies the source. Typed messages can omit it or use `"typed"`. Keep group edits on the structured routes below.

Guest and signed-in web sessions can POST `/api/suggestions` with `{filters?, quantity?, group_id?}`. See the [request and response schemas](packages/contracts/groups.ts). The response contains city, local_minutes since midnight in India, remaining spend, weather and the full eligible offers for client ranking. The cart and conversation are read-only here. The account limit is 30 requests per minute.

- Use the existing search filters except limit. max_price is per portion. For two portions within ₹300 pass quantity 2 and max_price 150. The server applies the available budget across both portions. A personal cart with items constrains the restaurant. A table instead uses the table restaurant, both profiles, combined quantity limit and the smaller of the remaining table and diner budgets.
- Weather defaults to null. The injectable adapter accepts a supported city and an abort signal. It returns condition (rain, heat or other) and observed_at in epoch milliseconds. Each instance coalesces reads, caches for up to 15 minutes, and rejects future observations and readings at least 30 minutes old. Failures or a 2.5-second timeout give time-only suggestions. Set `OPEN_METEO_ENABLED=true` for the non-commercial demo. Only the fixed city centre and requested fields go to [Open-Meteo](https://open-meteo.com/). Current model estimates use UTC seconds converted to milliseconds. Any positive precipitation takes priority over heat (at least 32 °C). Otherwise the condition is other. On transport errors or timeouts the next request can retry after five minutes. Rate limits and other provider failures keep the 15-minute interval. Display a linked provider credit and [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) with derived weather. See [usage limits](https://open-meteo.com/en/pricing) before expanding or using commercially.

- On successful suggestion responses, the `X-Weather-Status` header reports `fresh`, `disabled`, `timeout`, `network`, `rate-limited`, `provider-error`, `invalid` or `out-of-date`. Only `fresh` includes a reading. The header never carries upstream messages or user data.

## Shared sandbox orders

Read `groups_enabled` from web GET `/api/state` before showing a table. This defaults on in development and off in Cloud Run and production. The server switch is `GROUP_ORDERS_ENABLED=true` or `false`. Before enabling in production, configure Firestore TTL on the timestamp field `groups.expires` in the existing stack. Access expires after two hours regardless of physical deletion. Table records contain private member IDs and may temporarily contain a host preview. The existing server-only Firestore rules apply.

Use a web bearer. Every successful write returns the new [GroupSnapshot](packages/contracts/groups.ts) unless specified below. Use its version as expected_version for the next operation. Both guests and signed-in users have an account identity. A group member_id is a random, table-specific identifier.

| Request | Behavior |
|---|---|
| POST `/api/groups` | Send name, restaurant_id and budget within the saved host limit. Optionally copy selected personal quantities with `copy: {expected_version, items: [{dish_id, quantity}]}`. This version refers to the personal cart. |
| POST `/api/groups/:id/invite` | Host sends expected_version. Returns invite, expires_at and group. Rotate by issuing a new link. Share only as a URL fragment `#join=<invite>`, strip it immediately and exchange in the request body. |
| POST `/api/groups/join` | Send invite and name. One successful exchange consumes the invitation. Links last up to 15 minutes. Join with the host's city. Eight people maximum including host. |
| GET `/api/groups/:id` | Refresh the current member's view. Each row shows name, portions, subtotal and readiness. Only host receives preview. All members see status after placement. |
| POST `/api/groups/:id/actions` | Send expected_version and an action from the table below. |
| GET `/api/groups/:id/events` | Use authenticated fetch SSE. Read an initial snapshot, then snapshot events for changes. On failure stop, reload membership and reconnect only while viewing the table. |

| Action | Additional fields and rules |
|---|---|
| set | dish_id and absolute quantity for the caller only. Zero removes a row. Editing clears readiness. Up to 100 portions of a dish across diners. |
| ready | ready boolean for the caller. Guests must mark ready before host lock. |
| leave, remove | Guest leaves with 204 or host removes member_id while open. Both drop that diner's lines and invalidate outstanding invites. |
| lock, reopen | Host freezes edits and revokes invites. Reopening clears readiness and approvals. Changed profiles require review before checkout. |
| preview | Host receives a fresh five-minute approval ID on a locked, nonempty table. Display the exact itemized preview and delivery address privately. |
| approve | Host sends confirmation_id after explicit approval. Above ₹2,000 show the new preview and require a second deliberate approval with its own ID and latest table version. |

A stale write returns 409. Reload before editing. Missing membership or expired access returns 404, and unauthorized roles return 403. Invalid input or a business rule violation returns 400. A lost approval response can be retried with the exact same expected_version and confirmation_id. Replaying the most recently accepted approval returns the current snapshot without a second order. Firestore commits the table and the host's order in one transaction. Profile checks run at lock, preview and placement. Personal carts and their approval state remain separate.

Streams poll every five seconds for up to 12 snapshots per connection, rechecking the bearer and membership. Each sample normally reads one token and one table document, plus the host order after placement. Reconnect with backoff or refresh the snapshot on demand. An instance allows 60 table requests, five creations, ten join attempts and four streams per account per minute, with an additional 30 join attempts per IP. A healthy shared Redis limiter applies quotas across instances. The table itself uses Firestore across instances.
