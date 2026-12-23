[![Twiggy Genie · Order in English or Hinglish. You get the final say.](docs/twiggy-genie.jpg)](https://twiggy-genie-ibh4g3ejba-el.a.run.app/)

<p align="center">
  <strong><a href="https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/order">Start a guest order</a></strong> ·
  <a href="https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/playground">Try MCP</a> ·
  <a href="https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/replay">Explore 40 cases</a> ·
  <a href="ARCHITECTURE.md">Architecture</a> ·
  <a href="#run-locally">Setup</a> ·
  <a href="#test-logins">Test logins</a>
</p>

# Twiggy Genie

**What happens when you ask for chicken biryani for two, but the city menu has no match?** Genie checks the local menu, explains what’s missing and offers related dishes that fit your limits. If nothing fits, it asks what you’d like to change. Your basket stays empty until you choose.

Twiggy Genie is an **India AI Open · Round 2 · AI Engineer (Build)** project. It pairs a conversational ordering app with a Model Context Protocol (MCP) server. Both use the same prices, eligibility checks and checkout rules. Every order is simulated. No money changes hands and no food is delivered.

## Try it in 90 seconds

Start a [guest order](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/order). For the example below, open **Preferences** and choose **Delhi**, **Non-vegetarian**, a **₹500** budget and no exclusions on a fresh test profile.

| Say or do | What to watch |
|---|---|
| **“Chicken biryani for two”** | No Delhi listing matches. The cards explain the connection to chicken or rice and quote both portions. The basket is still empty. |
| **“Dusra wala dikhao”** | Inspect the second option. Asking to see it leaves the basket unchanged. |
| **“Haan pehla wala”** | Choose the first item in the newly displayed list. Check the restaurant, quantities, allergens, total and ETA on the receipt. |
| **Yes, place order** | Only this final approval places the sandbox order. Track it in [Orders](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/orders). Cancel before preparation starts at 25 seconds. |

**Two ways to handle a missing dish.** In the first two screens, a Delhi guest chooses a different dish directly. The last screen shows why a Mumbai dessert request ended without a suggestion.

| 01 · Compare choices | 02 · Review the ₹368 preview | 03 · Inspect a strict miss |
|:---:|:---:|:---:|
| ![Delhi offers with two-serving prices and an empty basket](docs/suggestions.png) | ![Two Kung Pao Chicken portions at ₹184 each awaiting approval](docs/preview.png) | ![Mumbai replay shows zero dessert listings and a request to change category](docs/evidence.png) |

*Captured on the local build at 390 px. The ₹368 total is the simulated menu price.* Try **“do pav bhaji aur ek pani puri 500 ke andar”** in a fresh Bengaluru session to compare a complete meal instead.

## Feature status

| Capability | Status and limits |
|---|---|
| **Identity and preferences** | Live guest and email/password accounts. Save city, diet, seven supported allergen exclusions, budget and optional address or coordinates. Registered users can edit their name, birthday, favourite cuisines and spice preference. |
| **Catalogue and search** | 3,000 dishes at 120 restaurants across Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and Pune. The supplied snapshot determines availability. Browse menus, refine results and compare total price and ETA. |
| **English, Hinglish and voice** | Typed requests and follow-ups are live. Browser dictation and read-aloud depend on device support and permission. Check the transcript before sending. Approval stays manual. |
| **Meal planning** | [Compare meals](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/plan) from a single restaurant. Review any proposed budget or ETA change before adding the whole meal. |
| **Group ordering** | Live. Invite up to seven friends, collect separate selections and freeze a shared receipt. The host approves the order. Personal baskets stay separate. |
| **Checkout and history** | Five-minute previews, a second approval above ₹2,000, simulated status updates, cancellation before preparation and paginated private history. |
| **Contextual suggestions** | Local time and optional city weather from [Open-Meteo](https://open-meteo.com/). Time-only suggestions remain available when weather is stale or unavailable. |
| **MCP** | Eight core tools, two additional meal tools on an opt-in endpoint and a [read-only playground](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/playground). |
| **AI and infrastructure** | Hosted GPT-5.4 extraction, Gemini deployment baseline and deterministic local rules. [Redis support](REDIS_DESIGN.md) is implemented and disabled in production. |

**Food safety.** The catalogue cannot establish cross-contact risks or verify unlisted ingredients. Keep dietary restrictions in Preferences and inspect the preview. The photos are illustrative. [Image credits](apps/web/public/food/credits.txt)

## Test logins

| What to test | How to get in |
|---|---|
| Public evidence | Open [Results](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/results) or [Replay](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/replay). No login or guest creation. |
| Ordering as a guest | Choose **Start an order**. A fresh guest needs no email or password. Use a separate browser profile for a second diner. |
| Registered profile and sign-in | On your **local** server, open **Account → Create an account**. Use `judge@example.invalid` and choose a private test password of 8–128 characters. Complete or skip onboarding. Log out and sign back in with the same pair. |
| MCP client | Use **Connect MCP → Create personal token** after signing in, or create an isolated evaluation session with the command below. |

There is no pre-seeded shared password. The example address works after local signup. The memory store resets on restart. Sessions last 24 hours unless revoked earlier. For hosted registration, use an address you control and a unique password. Never send account details in chat.

## Run locally

Use **Linux x86-64** with Bash, curl, tar, xz, Git with SHA-256 repository support and **Python 3.10+**. On Windows, use an x86-64 Linux distribution under WSL 2. The data importer uses Unix file locking and Python’s strict zip iteration. The Firebase test helper downloads a Linux x86-64 JRE.

`source scripts/runtime.sh` selects **Node 24.24.0** and **npm 11.21.3**. Initial setup needs access to nodejs.org, npm and the [organiser’s dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip).

```bash
git clone https://github.com/yash-rai-93/twiggy-genie.git
cd twiggy-genie
source scripts/runtime.sh
npm ci
npm run data
npm run build
cp -n .env.example .env
node --env-file=.env --import tsx apps/server/main.ts
```

Open **[localhost:3000](http://localhost:3000)**. The initial build serves both the React app and the API. Rebuild after frontend edits. To use the built-in defaults without a file, run `npm start`. The environment file is read only when explicitly loaded. Existing shell exports take precedence.

<details>
<summary><strong>Environment guide and common setup issues</strong></summary>

[.env.example](.env.example) runs without cloud credentials or a paid model.

| Variable | Local setting | Purpose |
|---|---|---|
| `PORT`, `PUBLIC_ORIGIN` | `3000`, `http://localhost:3000` | Keep the port and browser origin in sync. |
| `STORE` | `memory` | Ephemeral users, carts and orders. The Firebase test command manages its own emulators. |
| `GENIE_MODEL` | `rules` | Local extraction. The deployed GPT switch is controlled separately through Firestore and Secret Manager. |
| `GROUP_ORDERS_ENABLED` | `true` | Enables shared tables for local testing. |
| `OPEN_METEO_ENABLED` | `false` | Enable only when you want outbound city weather requests. |
| `REDIS_HOST` | empty | Local counters and direct catalogue reads. Leave the optional Redis credentials blank. |

If the menu is missing, rerun `npm run data` and check that the archive verifies. If the API responds but the page is absent, run `npm run build`. Run `npm run doctor` for a contributor workspace check. GitHub and cloud tooling are useful for contributors and deployment. See [development](DEVELOPMENT.md) for the full environment.

</details>

## Connect an MCP assistant

The hosted Streamable HTTP endpoint is `https://twiggy-genie-ibh4g3ejba-el.a.run.app/mcp`. Supply a bearer on each request. Keep it private and avoid recording the terminal. Start the local service first, then run this discovery example in another private terminal. The first Inspector run may download the pinned CLI.

```bash
BASE=http://localhost:3000
TOKEN=$(curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).token")
npx -y @modelcontextprotocol/inspector@2.20.0 --cli "$BASE/mcp" \
  --header "Authorization: Bearer $TOKEN" --method tools/list
unset TOKEN
```

| Stage | Core tools |
|---|---|
| Discover | `search_restaurants` · `get_menu` |
| Build | `add_to_cart` · `view_cart` |
| Approve | `preview_order` · `place_order` |
| Follow up | `track_order` · `cancel_order` |

Use `/mcp/meals` with a web or personal MCP bearer for `quote_meal` and `add_meal_to_cart`. Evaluation sessions cannot access this extension. External clients must display the current preview and collect explicit consent before calling `place_order`. [Full API contracts](API_SPEC.md)

## Evaluation results

**36/40 strict passes · 0 measured safety violations · 0 execution errors.** The 40 supplied tasks contain 13 distinct requests, including clarifications and searches. There were 17 simulated purchases. [Inspect the recorded cases](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/replay) · [Download JSON](apps/web/diagnostics.json) · [Methodology](EVALUATION.md)

| Evidence | What it measures |
|---|---|
| Original strict benchmark | 36/40 offline with rules. All four failures remain in the score. |
| City inventory audit | No chicken biryani in Delhi or Pune and no dessert listings in Mumbai or Hyderabad. Excluding those four verified misses leaves 36 passes across 36 remaining tasks. |
| Handling of the four misses | Two eligible alternative lists and two refusals. None changed the cart. |
| Additional recovery exercises | 4/4 reached a confirmed sandbox checkout after a deliberate choice. These are separate from the 40. |
| Historical hosted Gemini | [36/40 on the retest](https://github.com/yash-rai-93/twiggy-genie/issues/18#issuecomment-7963645966), including one rules fallback in 35 extraction attempts. |
| Deployed GPT-5.4 | Two targeted release checks covered a suggestion and a refusal. No full hosted GPT score is claimed. |

### Reproduce the checks

From a fresh shell at the repository root, use the pinned runtime and the verified data. The counts below are from the [release and final verification](docs/verification.md). The focused 15 overlap the integration suite.

| Command | Coverage |
|---|---|
| `node scripts/regression.mjs` | 15/15 named ordering and safety cases, offline |
| `npm test` | 482 memory passes and one emulator-only skip |
| `npm run test:firebase` | 483/483 with Firebase emulators, plus seven setup checks |
| `npm run test:redis` | 8/8 against disposable local Redis 7 with TLS and OpenSSL |
| `npm run e2e` | 156/156 across desktop, tablet and mobile Chromium. Install Chromium with `npx playwright install chromium` if needed. |
| `env -u EVAL_URL STORE=memory GENIE_MODEL=rules npm run eval` | Original benchmark on loopback. See `results/latest.json`. |

## AI usage log

Codex Cloud sessions A and B contributed implementation, tests, design and reviews. The ordering model extracts constraints from food text. The server checks the menu, computes prices, validates consent and places the sandbox order. [AI usage log](AI_USAGE.md) covers who changed what, review findings, data sent to models, fallback behaviour and recorded cost.

## Deployment and further reading

[Production](https://twiggy-genie-ibh4g3ejba-el.a.run.app/) runs on Cloud Run in Mumbai. [Release 571b125](https://github.com/yash-rai-93/twiggy-genie/actions/runs/51382472533) passed quality checks, rollout and published-image scanning. The [Google Cloud installer](infra/README.md) enables billable services. Local setup needs none of them.

[Architecture and data model](ARCHITECTURE.md) · [Design decisions](DECISIONS.md) · [Operations](infra/OPERATIONS.md) · [Security](SECURITY.md) · [Judge walkthrough](DEMO.md)
