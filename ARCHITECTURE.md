# How Twiggy Genie handles an order

[Run the app](README.md#run-locally) · [Data model](#data-model) · [Consent](#checkout-and-consent) · [Trade-offs](#trade-offs) · [API contracts](API_SPEC.md)

A customer in Delhi asks for two chicken biryanis. The language model can identify the dish and quantity. The **catalogue** determines whether the dish exists in Delhi, the **planner** decides whether to offer alternatives and the **commerce service** decides whether a basket can be changed or placed. Each decision has a different source of truth.

## System diagram

```mermaid
flowchart TB
  Web["React web app"] -->|"HTTPS and SSE"| API
  Client["External MCP assistant"] -->|"Streamable HTTP"| MCP
  subgraph Run["One Cloud Run service · asia-south1"]
    API["Express · web API"] -->|"chat"| Plan["Genie planner"]
    Plan -->|"SDK over loopback HTTP"| MCP["MCP server"]
    API -->|"cart, meals and groups"| Commerce["Commerce and eligibility"]
    MCP -->|"validated tools"| Commerce
    Commerce --> Menu["In-memory catalogue"]
    Commerce --> Store["Transaction store"]
    Plan --> Rank["Deterministic ranking"]
  end
  Plan -.->|"food text"| Extract["GPT-5.4 or Gemini"]
  API -->|"registered login"| Auth["Firebase Authentication"]
  API -.->|"city centre only"| Weather["Open-Meteo"]
  Store --> DB[("Firestore")]
  API -.->|"optional quotas"| Cache[("Redis · off")]
  Menu -.->|"optional public IDs"| Cache
  classDef main fill:#163d30,color:#fff8e9,stroke:#163d30
  classDef input fill:#fff1d3,color:#321c14,stroke:#be3318
  class Plan,Commerce,MCP main
  class Client,Web input
```

The [server](apps/server/app.ts) serves the compiled web assets, JSON API, server-sent events (SSE) and MCP on one origin. The [planner](packages/agent/index.ts) calls the [official MCP client](packages/mcp-server/index.ts) with the caller’s bearer over the service’s own HTTP port. External assistants use the same eight tools at `/mcp`. The optional `/mcp/meals` endpoint adds two meal tools. Web-only collaboration and profile routes have separate authorisation rules.

**Reading the diagram.** Solid lines show application calls and storage. Dotted lines show integrations that can be omitted in local rules mode. Local development swaps Firestore and Firebase Authentication for a process-local store. Production startup rejects memory storage and emulator endpoints. See the [production checks](infra/OPERATIONS.md) for deployment-side controls.

## From a request to three choices

1. **Identify the caller.** The server resolves a scoped bearer, checks its expiry and loads that user’s ordering profile. Only registered web sessions can read or edit the optional private personalisation record. Chat state includes recent context and up to ten recent orders.
2. **Interpret the message.** Deterministic handling covers commands such as confirmation. On an extraction turn, the selected model returns a structured hint. The parser also reads explicit text constraints. A conflicting model hint cannot authorise a purchase or relax an explicit limit. Ambiguous edits require clarification. See the [provider and privacy log](AI_USAGE.md#runtime-models).
3. **Find an eligible meal.** Join dishes to open restaurants in the selected city. Apply diet, listed allergens, quantities, remaining budget, timing and any existing single-restaurant constraint. Menu inspection can show unavailable items with reasons. Search and checkout check eligibility independently.
4. **Compute the quote.** Each line costs quantity × catalogue unit price in integer rupees. No fees are added. ETA is the longest preparation time plus `ceil(3 × distance_km)` using Haversine distance. With no coordinates, use the centroid of the city’s restaurants. The supplied open flag controls availability.
5. **Rank and explain.** The [ordinary ranker](packages/recommendations/index.ts) rewards shorter ETA, lower price relative to budget, higher rating, spice fit and previously delivered favourites. Explicit price or ETA sorting takes priority. Duplicate dish names are collapsed and IDs break ties.
6. **Recover only with permission.** A failed exact lookup can trigger a second read-only search. The [relatedness filter](packages/recommendations/related.ts) runs before pagination. The planner presents at most three eligible alternatives with reasons, total for the requested portions, venue, diet and ETA. If none qualify, it explains the limit and asks before broadening the request.

### How relevance works

Sweet and savoury categories are separated first. A sweet match scores 6. For savoury foods, a named main ingredient contributes 8, a rice match 5, a shared meal family or handheld format 4 and a matching cuisine 2 (5 for a cuisine-only request). A flexible handheld request that explicitly prioritises cost or time may qualify for a clearly described savoury trade-off at 4. The minimum is **4 before personalisation**. Favourite cuisine adds 0.75 and ordinary rank contributes less than 1. These are name and category heuristics. The eligibility checks use catalogue fields.

[Visible choices](packages/agent/recovery.ts) expire in five minutes and bind the list ID, cart and taste versions, prices and original constraints. “Dusra wala dikhao” narrows the displayed list without writing. A deliberate choice must reference the current offer list. A fresh menu lookup checks price and eligibility before mutation. Stale choices, changed restrictions and simultaneous edits require a refresh.

## Data model

The diagram shows logical relationships. Each group produces at most one order, and a personal order has no group. Firestore embeds several objects in the user or group document. Restaurant and dish rows live in the image.

```mermaid
erDiagram
  RESTAURANT ||--o{ DISH : lists
  ACCOUNT ||--o{ SESSION : owns
  ACCOUNT ||--o{ ORDER : places
  ACCOUNT ||--o{ CART_LINE : holds
  DISH ||--o{ CART_LINE : identifies
  ACCOUNT ||--o| PREVIEW : reviews
  ACCOUNT ||--o{ MEMBERSHIP : joins
  DINING_GROUP ||--|{ MEMBERSHIP : includes
  RESTAURANT ||--o{ DINING_GROUP : supplies
  DINING_GROUP |o--o| ORDER : produces
```

| Location | Fields and lifetime | Invariant |
|---|---|---|
| Image · `restaurants.json` and `dishes.json` | Restaurant ID, city, coordinates, cuisine and open flag. Dish ID, restaurant ID, rating, price, diet, allergens, spice and prep time. | A [verified import](DATA_PIPELINE.md) validates the pinned archive and IDs. Whitelisting removes untrusted descriptions. Raw evaluation prompts stay out of the serving image. |
| `users/{uid}` | Ordering profile, optional personalisation, lines keyed by dish ID, version, pending preview, conversation, meal limits and expiring chat lock. | Cart mutations advance the version and retire consent. Preference-only changes have a separate version. A confirmed ordering reset checks the cart and profile versions. |
| `users/{uid}/orders/{orderId}` | Snapshot of lines, delivery details, total, ETA, placement time and cancellation state. | Create once for the owner. An older order stays readable by ID even when outside the recent-history page. |
| `tokens/{digest}` | Account ID, web/MCP/evaluation scope, expiry and session-specific meal material. | Session lookup uses a token digest. Expiry is enforced after 24 hours even if TTL cleanup is delayed. Logout revokes the current session. |
| `groups/{id}` | Host and members, individual lines, ready flags, invite digest, version, phase, pending approval and optional order ID. | One restaurant and city. A table lasts two hours. Invitations are single-use and expire within 15 minutes. |
| `modelControl/gpt54`, `modelSpend/gpt54-readiness-v1`, `modelSpend/gpt54-YYYY-MM-DD` | Activation state, reviewed version, readiness receipt and shared UTC spend reservations. | The production switch and approval are rechecked when reserving an attempt. The provider secret lives in Secret Manager. |

The [store](apps/server/store.ts) performs Firestore transactions on the server. Clients have no direct Firestore access. Guest and evaluation identities use fresh IDs. Registered login uses Firebase Authentication. Signup and the first successful login of an older account initialise missing personalisation without rewriting existing ordering choices. Private fields are omitted from group, MCP and model payloads. The [private history API](API_SPEC.md#private-order-history) pages ten orders at a time by default.

## Checkout and consent

```mermaid
sequenceDiagram
  actor D as Diner
  participant C as Web or MCP client
  participant S as Commerce service
  participant F as Transaction store
  C->>S: Preview current basket
  S->>F: Validate lines and save expiring preview
  S-->>C: Snapshot and single-use confirmation ID
  C-->>D: Show quantity, price, ETA and address
  D->>C: Explicit approval
  C->>S: Submit displayed confirmation ID
  alt Total above ₹2,000
    S->>F: Revalidate and replace first approval
    S-->>C: Second preview with a new ID
    C-->>D: Ask again
    D->>C: Separate approval
    C->>S: Submit second ID
  end
  S->>F: Recheck snapshot, create order, consume consent and clear lines
  F-->>S: Committed order
  S-->>C: Order receipt
```

A confirmation belongs to one account and one basket snapshot for five minutes. [Placement](packages/commerce/index.ts) rechecks version, address, current prices, quantities, item metadata, total and ETA. A failed check stops the sequence. At exactly ₹2,000 one approval is sufficient. A larger order requires two distinct approvals. The chat client must echo the visible preview ID. External MCP clients must show the preview and obtain consent themselves.

**If the response is lost**, reconcile with saved orders and cart before another action. Successful placement consumes the pending preview in the same transaction. The simulator derives accepted, preparing, out for delivery and delivered at 10, 25, 50 and 90 seconds. Cancellation closes at preparation. The SSE order stream samples status every three seconds.

### Which state changes together?

- **Meal plans.** A quote is read-only. Its limits and cart version bind the selected offer. A changed budget or ETA requires explicit acceptance. The server rechecks the complete meal and writes all additions together. A separate checkout still follows.
- **Group orders.** An invitation link carries the invite in a URL fragment. A member edits their own lines. An edit clears readiness. The host locks a versioned receipt after guests mark ready. Placement checks current member constraints, writes the host’s order and updates the group atomically. Individual carts stay separate. See [group contracts](API_SPEC.md#shared-sandbox-orders).
- **Preferences.** A change to a name, birthday or taste leaves the personal cart intact. Changing ordering restrictions requires explicit reset on a registered account with an active cart. Group approvals are checked against current profiles.

## Deployment and failure handling

GitHub Actions runs [quality checks](.github/workflows/quality.yml), uses Workload Identity Federation, publishes an immutable image to Artifact Registry and stages a candidate with no traffic. The [release script](infra/release.sh) checks the candidate, verifies the current main commit, switches traffic and checks the live URL. A failed live check restores prior traffic. The [published-image scan](.github/workflows/gcp.yml) runs **after** rollout. A failed scan requires operator review. Terraform manages service configuration, monitoring and private state separately from release traffic.

| If this dependency fails | User-visible effect |
|---|---|
| Model access, validation, timeout or app allowance | Local rules handle familiar phrases. There is no automatic second provider call. |
| Weather source | Suggestions use city time. Only the city centre is sent to Open-Meteo. |
| Optional Redis | Per-instance counters and local menu reads take over. During degradation new chat turns use rules. Redis is disabled on the verified release. |
| Store or network | A write may have completed before the response was lost. Refresh state before deciding whether to retry. |

Public `/api/readiness` reports configured Redis and hosted GPT state. It does not prove end-to-end model availability, billing continuity or alert delivery. Use [operations checks](infra/OPERATIONS.md) and [release evidence](docs/verification.md). The [independent evaluator](EVALUATION.md) reads pinned source files directly and runs recovery journeys separately. The public results pages display sanitised recordings.

## Trade-offs

| Decision | Benefit | Cost and trigger to revisit |
|---|---|---|
| One Cloud Run service with real MCP over loopback | Shared commerce rules for external assistants and web chat. A single revision is easy to verify. | HTTP and validation add latency. Separate services when independent scaling justifies another failure boundary. |
| Immutable in-memory catalogue | Fast deterministic lookups across 3,000 dishes. Reproducible inventory evidence. | Menu or opening changes require a rebuild. A merchant inventory feed would need freshness guarantees. |
| Firestore transactions and embedded state | Strong consistency for consent and an order without a separate queue. | Reads cost money and simultaneous edits contend on one account or group. Measure retries before splitting documents. |
| Structured extraction and a deterministic planner | Flexible language with testable actions and bounded model authority. | Unfamiliar phrases and food families can be missed. Evaluate new vocabulary independently before expansion. |
| Local counters with optional managed Redis | No idle cache cost in the current deployment. | Limits are per instance. A shared quota requires private networking, TLS and a funded Redis service. |

[Decision history](DECISIONS.md) · [Redis design](REDIS_DESIGN.md) · [Async processing](ASYNC_ARCHITECTURE.md) · [Event schemas](EVENT_SCHEMAS.md) · [Data recovery](MIGRATION_PLAN.md) · [Database audit](DATABASE_AUDIT.md)
