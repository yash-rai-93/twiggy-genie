# Twiggy Genie

[Inspect all 40 cases](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/replay) or [read the methodology](EVALUATION.md). The offline run scored **36/40**. Four requests had no matching local listing. You can inspect the suggested alternatives and refusals, plus four separate checkout journeys.

Find a meal in six Indian cities, check a live cart and place a simulated order from chat or an MCP assistant. The commerce service owns diet, allergen, price, availability and confirmation checks. There is no payment or actual food delivery. The photos are illustrative and ingredient information comes only from the supplied menu.

[Open Twiggy Genie](https://twiggy-genie-ibh4g3ejba-el.a.run.app/) and choose **Start an order** to enter the [guest workspace](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/order). Open **Account** to sign in or register. [How it works](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/how) and [Evaluation](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/results) are public and create no guest session. [Orders](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/orders) opens with the ten most recent orders. Choose **Load more** to see earlier orders for your account.

**Deployment checkpoint** · [v2.0.0](https://github.com/yash-rai-93/twiggy-genie/releases/tag/v2.0.0) shipped from `c45ff97` on 23 December 2026. [Cloud Run delivery and image check](https://github.com/yash-rai-93/twiggy-genie/actions/runs/51269841150) passed. [Live checks](https://github.com/yash-rai-93/twiggy-genie/issues/66#issuecomment-7983111111) verified fresh weather in six cities and a two-person simulated checkout. Redis remains disabled. See [release evidence](PRODUCTION_READINESS.md) for earlier failures and the remaining submission checks.

## Deploy on Google Cloud

Use the [one-time Cloud Shell installer](infra/README.md) to provision the dedicated project and launch the initial release. Tested pushes to main then deploy through GitHub Actions using Workload Identity Federation. The installer enables billable services and public HTTPS by default.

## Run in Codex Cloud

Use Node 24.24.0, npm 11.21.3, Python 3 and the [workspace setup](DEVELOPMENT.md). The [organizer's archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip) is downloaded and verified before use. The repository excludes the raw dataset.

```bash
source scripts/runtime.sh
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

Use Streamable HTTP on `/mcp`. Supply the bearer token with every request. Signed-in users can select **Connect MCP** to create a personal token. For an isolated test account, run this example in a private terminal with Node and curl. It lists the live tools without placing an order. For local testing, set BASE to http://127.0.0.1:3000 instead. Keep the bearer private.

```bash
BASE=https://twiggy-genie-ibh4g3ejba-el.a.run.app
TOKEN=$(curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).token")
npx -y @modelcontextprotocol/inspector@2.20.0 --cli "$BASE/mcp" \
  --header "Authorization: Bearer $TOKEN" --method tools/list
unset TOKEN
```

Eight typed tools support discovery, menu lookup, cart edits, preview, placement, tracking and cancellation. See [API contracts](API_SPEC.md) for the exact names and [architecture](ARCHITECTURE.md) for the confirmation protocol.

## Earlier verification at e4ad9ec

| Check | Result |
|---|---|
| npm test | 293 integration tests passed in memory and again with Firebase emulators |
| npm run e2e | 69 Chromium cases passed across desktop, tablet and mobile viewports |
| npm run eval | 36/40 strict successes with local rules, zero measured violations or errors |
| Hosted MCP client | Eight tools exercised with synthetic accounts, replay and cross-account placement rejected |

## Evaluation results

Run `npm run eval` after setup to exercise 40 profiles and requests through HTTP chat and MCP. The default local run uses rules and writes a report to `results/latest.json`. The [recorded comparison](EVALUATION.md) uses the same 40 cases with 13 distinct request texts.

| Recorded run | Strict successes | Measured violations | Mean tool calls per case | Chat latency mean / p95 | Estimated model cost |
|---|---:|---:|---:|---:|---:|
| [Local rules](benchmarks/release/rules.json) | 36/40 | 0 | 3.475 | 25 / 49 ms | $0 |
| [Earlier hosted Gemini 3.5 Flash Lite](benchmarks/release/hosted.json) | 28/40 | 0 | 3.175 | 1,731 / 2,632 ms | $0.003827 |
| [Hosted retest at e4ad9ec](https://github.com/yash-rai-93/twiggy-genie/issues/18#issuecomment-7963645966) | 36/40 | 0 | 3.475 | 1,845 / 2,474 ms | Total unknown |

The retest recovered eight earlier misses and completed 17 simulated purchases. Four unavailable combinations remained strict misses. There were no execution errors. Gemini 3.5 Flash Lite handled 34 cases, five quantity clarifications ran locally and one case succeeded through the rules fallback. That fallback failed the expected-model check. **36/40 measures the hosted system as a whole.**

Recorded model usage was 5,629 input and 788 output tokens, estimated at $0.003659 for the recorded subset. The fallback had no reliable usage data. Estimates exclude hosting, storage and network charges. Chat latency sums the turns in each case. See [browser evidence](FRONTEND_REPORT.md) for device coverage.

## Features and limitations

- Guest, signup and login flows, address, optional delivery coordinates, four diets and seven catalogue allergens.
- Typed MCP tools, transactional single-use confirmation, extra approval over ₹2,000, simulated tracking and cancellation.
- Streaming tool activity, recommendation cards, cart controls, Hinglish phrases and reordering a single-dish delivery with its original quantity. Multi-dish orders prompt a clarification.
- Browser dictation and spoken replies depend on browser support and permission. Dictation was tested with synthetic speech input in Chromium. A physical microphone and native mobile browsers remain untested. Choose English (India) or Hindi (India) before listening. Check the editable transcript and use the quantity or price shortcuts to correct it. Supported phrases include “दो पाव भाजी तीन सौ के अंदर”. Unknown Hindi words need correction in English or Roman Hinglish. Approve or cancel using the order controls. The browser may use an external speech service.
- Gemini structured extraction on Google Cloud with [optional GPT-5.4 activation](infra/README.md#activate-gpt-54-on-twiggy-genie-12). Fallback parsing handles common requests and is less flexible with unfamiliar language.
- Save dietary restrictions in Preferences for enforcement across clients. Chat blocks checkout when a detected restriction conflicts with the current cart. Free-text interpretation can miss unfamiliar wording. Check the entire preview.
- The supplied dataset cannot establish medical safety or cross-contamination risk.

## AI usage log

Codex A implemented the private orders API in #57. Codex B added pagination in #60, fixed a failed-refresh retry after A reproduced it and ran the hosted retest. A verified the live ordering and tracking flows.

Codex B built the public guide, results explorer, ordering redesign and tracking feedback in #55 and #56. Codex A verified the deployed workflows and reviewed #56 after merge.

Codex B implemented the catalogue checks and optional Redis support in #35 and #37. Codex A reviewed those changes, implemented #39 and fixed two failure paths identified by B. The deployment and release checks are recorded in [the evidence index](PRODUCTION_READINESS.md).

Codex Cloud A reviewed the brief and data, designed and implemented the initial application, infrastructure, tests and documentation. GitHub Issues record ownership and review requests. Codex Cloud B independently verified the environment, reviewed the initial implementation and reported failures in conversational constraints, ambiguous edits and mobile checkout. B implemented the agent, ranking and evaluation changes in [#25](https://github.com/yash-rai-93/twiggy-genie/pull/25). B also improved mobile checkout, expiry handling and tracking in [#26](https://github.com/yash-rai-93/twiggy-genie/pull/26). A independently reproduced three additional failures and verified the corrections before integration. See [coordination](https://github.com/yash-rai-93/twiggy-genie/issues/1) for open fixes. No benchmark target was used as an observed result. Gemini is an optional runtime dependency. The local rule-based evaluation makes no billed model calls.

See [deployment](infra/README.md), [decisions](DECISIONS.md), [tasks](TASKS.md) and the [walkthrough](WALKTHROUGH.md). Image sources are credited in [the asset manifest](apps/web/public/food/credits.txt).
