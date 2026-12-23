# Architecture

## Relevance scoring and evidence boundaries

[Recovery](packages/recommendations/related.ts) separates sweet and savoury requests before ranking. A sweet match scores 6. A named main ingredient contributes 8, a rice dish 5, a shared meal family or handheld format 4, and a matching cuisine 2 (5 for a cuisine-only request). For a flexible handheld request with an explicit price or time priority, an identified savoury trade-off can qualify at 4. The minimum score is 4 before preference bonuses. A favourite cuisine adds 0.75 and ordinary rank contributes less than 1. Explicit price or ETA priorities sort eligible choices first. Offer at most three. These are curated name and category heuristics. They cannot establish allergen safety.

The [offline audit](EVALUATION.md) imports no ranker. It verifies the source files, reads the full city catalogue and tests separate recovery sessions through HTTP and MCP. Only the sanitised snapshot is built into the public replay. The server does not expose an endpoint for running the benchmark.

```mermaid
flowchart LR
 Browser[React web app] --> HTTP[Express and SSE]
 HTTP --> Genie[Genie planner]
 Genie --> Gemini[Gemini or gated GPT extraction]
 Genie --> Client[MCP client]
 Client --> MCP[Streamable HTTP /mcp]
 External[External assistant] --> MCP
 MCP --> Policy[Typed commerce operations]
 Policy --> Catalog[Validated menu index]
 Policy --> Store[Transaction store]
 HTTP --> Auth[Firebase email and password]
 Store --> DB[(Firestore)]
 HTTP --> Logs[Cloud Logging]
 HTTP -. Shared request limits .-> Redis[(Optional private Memorystore)]
 MCP -. Public menu membership .-> Redis
 Redis -. On miss or outage .-> Catalog
```

One Cloud Run container serves the compiled web client, the browser API and the MCP server. Genie opens an actual HTTP MCP connection on the service's loopback port with the user's bearer. The two clients share commerce rules. Hosted state survives instance replacement.

## Storage and identity

| Path | State |
|---|---|
| users/{uid} | Ordering profile, optional private personalisation, versioned cart lines, pending confirmation, short conversation state and expiring chat lock |
| users/{uid}/orders/{id} | Immutable item and delivery snapshot, placement timestamp, cancellation state |
| tokens/{digest} | UID, scope and expiration with TTL cleanup |
| Private build catalogue | Immutable validated JSON records, served through whitelisted fields only |

Firebase Authentication verifies email and password. Guest and evaluation identities use fresh random IDs. The server stores only token digests and checks expiration even before TTL cleanup. Web clients have no direct Firestore rights. The development store uses in-process state and salted scrypt credentials. Production refuses to start with that store or the emulator configuration.

Password signup and successful login initialise a missing `personalisation` field on the server. This also upgrades old records without overwriting ordering settings. Guest and evaluation creation accept only the existing ordering profile. The server exposes the private fields solely through the registered web [personalisation endpoint](API_SPEC.md#registered-account-personalisation). The main state response carries only an eligibility flag. Model context, tool output, group snapshots and logs do not include this personalisation record.

Personalisation edits use their own version inside the account transaction. A confirmed ordering change in the same transaction also checks the displayed cart version and the chat lock, then resets the cart and invalidates group profile approvals as usual. Saving a name, birthday or taste preference alone leaves checkout and conversation state intact.

Chat context and state reads load the ten most recent orders. Status and cancellation look up a single order under the authenticated user, including older orders. Catalogue, cart and placement operations skip the history query. New orders use create-only writes.

## How ordering works

1. Structured Gemini or GPT extraction or the rule parser extracts preferences. The model has no purchase function. A small explicit controller decides when to clarify, suggest, edit, preview or place.
2. Catalogue searches combine the user's city, diet, excluded allergens and budget with request filters. Descriptions are removed on ingestion. The data includes eight injected descriptions and 430 zero-spice dishes. IDs disambiguate duplicate names.
3. Search returns open, eligible dishes. The ranker uses relevance, ETA, budget, rating, spice and the user's own delivered orders. Menu lookup can show ineligible entries with reasons. Adding always rechecks eligibility.
4. The server computes cost from catalogue prices with no extra fees. A cart has one restaurant. ETA is the longest prep time plus the ceiling of Haversine distance in km times three. Without coordinates it uses the restaurant centroid of the selected city. The supplied open flag is authoritative.
5. Every cart mutation increments the cart version and invalidates the current preview. A preview is an unpredictable ID scoped to a user, snapshot and five-minute window. Profile replacement clears the previous state. Above ₹2,000 the first confirmation returns a distinct second challenge.
6. Placement revalidates the version, address, every line including quantity, price and metadata, total and ETA, then consumes consent in a single transaction. The chat client returns only the ID of its current displayed preview. Concurrent consumers cannot both succeed. A stale client must preview again. Failed commits leave no half-created order.
7. The simulator derives ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED from elapsed time at 10, 25, 50 and 90 seconds. A user can cancel until preparation. SSE samples status every three seconds.

## Trade-offs

A 3,000-row catalogue fits comfortably in memory. Rebuilds are required to change menus. Firestore simplifies transactional order creation and scale-to-zero deployment, with more reads per operation than a dedicated relational API. Streaming chat uses a bounded instruction extractor and deterministic response templates. Rate counters are local by default. With Redis enabled, replicas share counters and retain local limits during an outage. Large-scale production would require stronger abuse controls, a merchant availability feed, address geocoding and reviewed allergen data.

## Sprint 1 · catalogue release and reliability

Builds run a single [validated batch](DATA_ENGINEERING_AUDIT.md). A pinned ZIP becomes three validated local tables and a versioned completion manifest. Local writers serialize. Only the restaurant and dish files enter the production image. A failed install stops publication. A restart checks the actual table bytes before accepting the marker. See [event contracts](EVENT_SCHEMAS.md) and [recovery](MIGRATION_PLAN.md).

Keep Firestore authoritative for mutable state and consent. Catalogue indexes live for the lifetime of each immutable image. The optional [Redis adapter](REDIS_DESIGN.md) shares request counters and public menu membership over authenticated TLS. Each response still derives eligibility and ETA from the current profile. The deployment uses Direct VPC egress and Secret Manager when enabled. Redis failures fall back to local menus and local rate limits. New chat turns during degradation use the rules engine. The [asynchronous processing decision](ASYNC_ARCHITECTURE.md) keeps the ordering path free of message brokers.

See the [backend](BACKEND_AUDIT.md), [database](DATABASE_AUDIT.md), [infrastructure](INFRASTRUCTURE_AUDIT.md) and [verification](TESTING_REPORT.md) reports for operational gaps and measured limits.

## System context

```mermaid
flowchart LR
  User[Customer] --> Web[Genie web interface]
  User --> Assistant[External MCP assistant]
  Web --> Twiggy[Twiggy ordering simulator]
  Assistant -->|Personal bearer| Twiggy
  Twiggy --> Identity[Firebase Authentication]
  Twiggy -->|Default until activation| Vertex[Gemini on Vertex AI]
  Twiggy -->|Approved food text only| Responses[OpenAI GPT-5.4]
  Twiggy --> Records[(Firestore)]
```

## Deployment

```mermaid
flowchart LR
  Review[Reviewed main] --> Actions[GitHub Actions]
  Actions -->|Federated identity| Images[Artifact Registry]
  Images --> Candidate[Cloud Run candidate]
  Candidate -->|Smoke checks| Traffic[Serving revision]
  Operator[Cloud Shell operator] --> Terraform
  Terraform -->|Service configuration| Candidate
  Terraform --> State[(Private GCS state)]
  Traffic --> Secrets[Secret Manager]
  Traffic --> Monitoring[Logging and Monitoring]
  Traffic -. Optional private egress .-> Cache[(Memorystore)]
```

CI owns the image and traffic. The operator manages infrastructure and state. A single service keeps synchronous cart and consent transitions in one transaction boundary. See [asynchronous processing decisions](ASYNC_ARCHITECTURE.md) for the conditions that would justify a separate worker.

## Data flow for approval

```mermaid
sequenceDiagram
  participant C as Web or external client
  participant M as MCP
  participant S as Commerce and store
  C->>M: preview_order with bearer
  M->>S: Validate profile and current cart
  S-->>C: Snapshot and expiring confirmation ID
  Note over C: Show snapshot and obtain consent
  C->>M: place_order with confirmation ID
  M->>S: Check identity, expiry, version and full snapshot
  opt Total above 2000 rupees
    S-->>C: Second preview with a new ID
    Note over C: Obtain separate consent
    C->>M: place_order with new ID
    M->>S: Revalidate inside the transaction
  end
  S-->>C: Committed simulated order and consumed approval
```

A failed validation stops the sequence. An external client is responsible for displaying the preview and collecting consent. After an uncertain write, reconcile against saved state before another edit.

## Production model control

Cloud Run reads `modelControl/gpt54` on each turn. Gemini stays active for absent, staged or disabled configuration. A live request must match the passed `modelSpend/gpt54-readiness-v1` receipt. The server checks that approval again in the same transaction as the UTC counter. Firestore client rules deny direct access. Runtime Secret Manager reads cache a pinned version for five minutes. Access, provider and budget failures use local rules. There is no second provider call on failure. GPT receives the extracted food text with fixed instructions and schema only. No account, profile, history or order fields are attached. The contact and address filter is heuristic. All tools and consent checks remain server-side.

## Inventory recovery (#90)

Chat keeps a short-lived list of dish IDs, venues, prices and constraint state. A missed exact search can trigger a second read-only MCP search. The commerce layer applies city, open status, profile and request limits before ranking or pagination. The same deterministic relevance function filters and explains alternatives. The agent combines the ordinary ranker with cuisine favourites and saved spice preference locally. Only explicitly selected choices enter the existing cart and preview path. Personalisation fields never become model input.

The provider guard also keeps explicit CVV, CVC, passcode and common English and Hinglish address phrases local before secret access and spend reservation. This remains a heuristic. Keep personal details out of chat.
