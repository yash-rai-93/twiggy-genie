# Twiggy Genie

Find a meal in six Indian cities, check a live cart and place a simulated order from chat or an MCP assistant. The commerce service owns diet, allergen, price, availability and confirmation checks. There is no payment or actual food delivery. The photos are illustrative and ingredient information comes only from the supplied menu.

**Release status** · Verified in Codex Cloud. The agent, commerce and checkout changes passed cross-session tests. Public GCP deployment and live Gemini benchmarks remain pending. No public test password is required. Start a guest session or create a new account using the profile icon.

## Deploy on Google Cloud

Use the [one-time Cloud Shell installer](infra/README.md) to provision the dedicated project and launch the initial release. Tested pushes to main then deploy through GitHub Actions using Workload Identity Federation. The installer enables billable services and public HTTPS by default.

## Run in Codex Cloud

Use Node 24.22.3, npm 11.19.1, Python 3 and the [workspace setup](DEVELOPMENT.md). The [organizer's archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) is downloaded and verified before use. The repository excludes the raw dataset.

```bash
npm ci
npm run data
npm run build
npm start
```

The service listens on port 3000. Defaults use an ephemeral store and deterministic language parsing. [Environment variables](.env.example) are read from the process. For a private configuration, run `node --env-file=.env --import tsx apps/server/main.ts`. Keep credentials outside Git.

Try “Order something spicy under ₹300 in 30 minutes, no peanuts, I am vegetarian” with Bengaluru selected. Ask “make it two” to test the budget limit, then review the cart and confirm. For Hinglish, try “₹300 ke andar kuch teekha veg mangwa do, peanuts nahi chahiye”.

## Optional Redis

[Distributed rate limits and public menu caching](REDIS_DESIGN.md) are off by default. Omit `REDIS_HOST` for local counters and direct catalogue reads. Run `npm run test:redis` with a TLS-capable Redis 7 binary and OpenSSL installed to test two app instances against a disposable local server. The [Terraform option](infra/README.md) defaults to `redis_enabled = false`.

## Connect an MCP assistant

Use Streamable HTTP on `/mcp`. Supply the bearer token with every request. Signed-in users can select **Connect MCP** to create a personal token. For a fresh isolated evaluation user, in a Codex Cloud terminal use the following commands. Replace BASE with the deployed service URL for live testing.

```bash
BASE=http://127.0.0.1:3000
TOKEN=$(curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).token")
npx -y @modelcontextprotocol/inspector@2.20.0 --cli "$BASE/mcp" \
  --header "Authorization: Bearer $TOKEN" --method tools/list
```

Eight typed tools support discovery, menu lookup, cart edits, preview, placement, tracking and cancellation. See [API contracts](API_SPEC.md) for the exact names and [architecture](ARCHITECTURE.md) for the confirmation protocol.

## Verification at 78e88b0

| Check | Codex Cloud result |
|---|---|
| npm test | 194 checks passed |
| npm run test:firebase | Same 194 passed with Auth and Firestore emulators |
| npm run e2e | 20 browser scenarios passed across desktop and mobile |
| npm run eval | 36/40 strict task successes, 0 measured safety violations |
| MCP Inspector CLI | All eight tools called via HTTP, replay rejected |
| Firebase emulator run | 3.475 calls per case, 125 ms mean, 112 ms median, 224 ms p95, $0 model usage |

These are rule-based runs. Four requested combinations were unavailable. Genie offered alternatives for three and declined one. All four count as strict misses. [Evaluation details and individual results](EVALUATION.md) explain the metrics, limitations and comparison with price-first sorting.

## Features and limitations

- Guest, signup and login flows, address, optional delivery coordinates, four diets and seven catalogue allergens.
- Typed MCP tools, transactional single-use confirmation, extra approval over ₹2,000, simulated tracking and cancellation.
- Streaming tool activity, recommendation cards, cart controls, Hinglish phrases and reordering a single-dish delivery with its original quantity. Multi-dish orders prompt a clarification.
- Browser dictation and spoken replies depend on browser support and permission. Dictation was tested with synthetic speech input in Chromium. A physical microphone and native mobile browsers remain untested. Dictation fills the input for review.
- Optional Gemini structured extraction on Google Cloud. Fallback parsing handles common requests and is less flexible with unfamiliar language.
- Save dietary restrictions in Preferences for enforcement across clients. Chat blocks checkout when a detected restriction conflicts with the current cart. Free-text interpretation can miss unfamiliar wording. Check the entire preview.
- The supplied dataset cannot establish medical safety or cross-contamination risk.

## AI usage log

Codex Cloud A reviewed the brief and data, designed and implemented the initial application, infrastructure, tests and documentation. GitHub Issues record ownership and review requests. Codex Cloud B independently verified the environment, reviewed the initial implementation and reported failures in conversational constraints, ambiguous edits and mobile checkout. B implemented the agent, ranking and evaluation changes in [#25](https://github.com/yash-rai-93/twiggy-genie/pull/25). B also improved mobile checkout, expiry handling and tracking in [#26](https://github.com/yash-rai-93/twiggy-genie/pull/26). A independently reproduced three additional failures and verified the corrections before integration. See [coordination](https://github.com/yash-rai-93/twiggy-genie/issues/1) for open fixes. No benchmark target was used as an observed result. Gemini is an optional runtime dependency. The local rule-based evaluation makes no billed model calls.

See [deployment](infra/README.md), [decisions](DECISIONS.md), [tasks](TASKS.md) and the [walkthrough](WALKTHROUGH.md). Image sources are credited in [the asset manifest](apps/web/public/food/credits.txt).
