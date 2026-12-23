# API contracts

Serve the website, JSON API and Streamable HTTP endpoint on one origin. The executable Zod [input and output schemas](packages/contracts/index.ts) are shared by the server and client. Monetary amounts are integer rupees and timestamps are UTC epoch milliseconds.

## Identity

- POST `/api/eval/token` accepts `{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}` and returns `{"token":"..."}` for a fresh user. Test profiles are immutable.
- POST `/api/auth/guest` accepts an optional `{"profile":{...}}` wrapper. POST `/api/auth/signup` and `/api/auth/login` accept email and password. Use the returned bearer on authenticated requests. POST `/api/auth/logout` revokes that session.
- POST `/api/token` issues an MCP-only credential for the current web user. Tokens expire after 24 hours. A missing or expired bearer returns 401.
- GET `/api/state` returns profile, cart and the most recent ten orders. PUT `/api/profile` replaces ordering preferences and resets the cart and conversation for guests. For registered users an equivalent PUT is a no-op and a changed PUT with an active cart returns 409. Registered editors should use the versioned, confirmed PATCH below.
- Diet values are veg, jain, eggetarian and nonveg. Send a supported city and optionally an address. Supply both lat and lng for a coordinate-based ETA. The default budget is ₹500. Supported allergens are dairy, peanut, tree_nut, soy, egg, gluten and shellfish. Unrecognized profile allergens fail validation.

## Registered account personalisation

GET `/api/state` includes `registered: true` only for a registered web account. Existing accounts gain this marker at their next successful password login. A missing marker means the client should omit onboarding and personalisation requests. Signup starts with a pending invitation, which the client can show immediately. On subsequent logins offer a dismissible invitation only while pending.

- GET `/api/personalisation` returns the [personalisation object](packages/contracts/personalisation.ts), initially `{"version":0,"onboarding":"pending","favourite_cuisines":[]}`. The version is independent of the cart.
- PATCH the same URL with `expected_version` and at least one change. The response is the full saved object. Set `onboarding` to `completed` or `dismissed`. Omitted fields are preserved. Remove `display_name`, `birthday` or `spice` with null and clear `favourite_cuisines` with an empty array. Use a trimmed name of 1–50 characters, a month/day pair including February 29 when applicable, distinct catalogue cuisines and mild, medium or spicy. No birth year. Render names as text.
- When deliberately changing ordering settings too, first explain the cart and conversation reset and obtain confirmation. Include `ordering: {profile, expected_cart_version, confirm_reset: true}` with the full ordering profile and current cart version in the same PATCH. An unchanged ordering profile preserves the cart. On success reload state after ordering edits. Personal fields alone never reset checkout. Use soft preferences only to rank eligible personal suggestions.
- Both operations require a registered web session (403 for guests, evaluation or MCP). A stale edit returns 409. Refresh both resources and review again before resubmitting. Validation failures return 400. On an uncertain outcome read the current values first. Never persist these fields in browser storage or send them to model, group or MCP clients.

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

Public `GET /api/readiness` runs the network limiter and checks the configured Redis connection. It reports `{"redis":"ready"}` or `{"redis":"disabled"}` with 200, and `{"redis":"fallback"}` with 503 during an outage. Only ready is acceptable for Redis rollout. Cloud Run also returns `gpt54` with `disabled`, `staged`, `live` or `unavailable` when the provider control is installed. It checks Firestore and, for active settings, cached runtime secret access. Live requires the approval receipt. This status does not test provider inference or available quota. Redis alone determines the HTTP status. Clients cannot change the provider.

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

## Meal planning and comparison (proposed in #75)

These routes use a guest or signed-in web session. The default MCP endpoint still exposes eight tools. Web and personal MCP bearers can opt in at `/mcp/meals` for those eight plus `quote_meal` and `add_meal_to_cart`. Evaluation sessions cannot use the extension. All three new meal paths share a 60-request account limit per minute. The [meal schemas](packages/contracts/meals.ts) define the strict payloads.

### Compare additions

POST `/api/meal-quotes` or call `quote_meal` with the current personal cart version.

```json
{
  "lines": [
    {"query":"Pav Bhaji","quantity":2},
    {"query":"Pani Puri","quantity":1}
  ],
  "limits":{"max_total_inr":500,"max_eta_minutes":30},
  "objective":"cheapest",
  "expected_version":0
}
```

- Supply 1–8 lines. Match a complete dish name or its base without the parenthesized variant, ignoring case and repeated whitespace. An optional `dish_id` pins a matching variant. Each line takes 1–100 portions with at most 100 per dish across the cart. For unusually complex requests exceeding 4,096 intermediate combinations at one step, narrow the variants by ID.
- Optional `diner` labels identify lines on screen only. Use the most restrictive shared diet and the union of excluded allergens in `limits`. Each choice is for the authenticated personal basket. A label confers no membership, access or approval at a shared table. Table copies and checkout use the independent group flow above.
- The response includes `version`, up to three complete `options`, `unmatched_lines` and `reason_codes`. Lines show additions. Totals and maximum ETA include any existing personal items. Each choice uses one open restaurant, with eligibility checked against the catalogue, saved profile and existing meal limits. The dataset has no real-time inventory. Requests with missing or incompatible lines produce no partial plan.
- Strict matches precede options requiring one or two changes. Within each tier, show distinct restaurants first, then additional variants if space remains. Objectives are `cheapest`, `fastest`, `rating` (mean dish rating across requested lines) and `balanced` (minimize total + 5 × ETA − 10 × mean rating). Ranking weights affect sorting only. Ties favor lower totals, shorter ETA and regular variants.
- For an empty cart at Bengaluru city centre with a vegetarian profile excluding peanut, the example gives two regular Pav Bhajis and one regular Pani Puri at Urban Junction 109 for ₹276. The 31-minute estimate requires explicit acceptance of `[{"field":"max_eta_minutes","from":30,"to":31}]`. Only the requested total and ETA are negotiable. Saved and previously committed limits remain binding.

### Accept a choice

POST `/api/cart/meal` or call `add_meal_to_cart`. Supply the returned `quote_ref`, `expected_version`, a new UUID `request_id` and `accepted_changes` matching the exact ordered changes after approval (empty array for a strict match). A quote lasts five minutes. Keep signed references private. They encode requested limits and item selections. No quote record, checkout preview or order is created by comparing.

The server rechecks the complete offer inside one account transaction. Success returns the standard cart, advances its version once and invalidates previous consent. Retry the same payload with the same request ID while this version is current. A different editor's change requires a refresh. Accepted restrictions appear as `meal_limits` in web state and apply on future edits, preview and placement until the basket empties, the profile resets or checkout succeeds. Always preview separately and obtain consent, including the second confirmation above ₹2,000.

Web errors include 404 for unknown or other-session references and 409 for expiry, changed terms, stale version or a competing chat write. Sessions created before this feature need fresh authentication to get a server-side signing key. Standard validation, scope and availability errors apply. MCP reports tool errors using its normal result envelope.

## Read-only MCP playground (proposed in #76)

POST `/api/playground/run` uses a web session and a fixed loopback SDK connection to `/mcp`. Only the following forms are accepted.

| Request | Response |
|---|---|
| `{"action":"list","args":{}}` | `tools/list` names, descriptions and read-only hints |
| `{"action":"search","args":{"query":"Pav Bhaji","limit":3}}` | `search_restaurants` with ordinary search filters, 1–5 results, default 5 |
| `{"action":"menu","args":{"restaurant_id":"R109"}}` | `get_menu` with one catalogue menu |

The [response schema](packages/contracts/playground.ts) returns `source: "mcp"`, action, validated args, tool, elapsed_ms and result. Venue coordinates are omitted. Browsers cannot supply a tool dispatcher, endpoint or alternate identity. Limit 30 attempts per account per minute, three-second SDK deadline, HTTP 503 on unavailability or 504 on timeout. No model call, replay data or persisted run history is involved.

## Alternative choices (#90)

`search_restaurants` also accepts optional `related_to` with a dish `query` or `cuisine`, and `omit_cuisines` with up to eight category names. These narrow eligible results before pagination. Price and time ordering remain explicit. Ordinary clients can omit both. All writes still use the original commerce tools.

A chat suggestion may include `offer_quantity` (servings per choice) and `alternatives` (dish ID to explanation). Each offer's price is the unit price. The card total multiplies it by servings. Send the returned `offer_list_id` with an ordinal or card selection so an older tab cannot change the portion count. An unbound selection asks for a new list. Select one of the latest options with `Add D1234` using its real ID or an unambiguous ordinal. Asking to see an option only narrows the list. Lists expire after five minutes and bind to the basket and saved taste versions. A selection rereads the menu and compares price and eligibility before a versioned cart mutation. Only the resulting preview can be confirmed.
