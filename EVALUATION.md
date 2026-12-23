# Evaluation

## Independent inventory diagnostics · 23 December 2026

[Download the sanitised record](apps/web/diagnostics.json) or open [Evaluation replay](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/replay). At 15:53 UTC, application `2760beaa99084603299a7cacd69a3afaeaebb6781539c52de1e8f0d6fda3fa67` scored **36/40 strict (90%)** in local rules mode. The 40 tasks include clarifications and queries. There were 17 simulated purchases, 0 execution errors and 0 measured violations. Median chat latency was 104 ms and p95 was 319 ms in this local run. The 35 extraction opportunities used rules by design, with zero fallbacks, provider tokens or model cost. These timings do not predict production performance.

| Strict miss | Requested inventory | Independently observed | Separate replay |
|---|---|---|---|
| 15 · Delhi | Chicken biryani for two | 0 matching dishes | Related options |
| 20 · Mumbai | Vegetarian dessert below ₹150 without tree nuts | 0 dessert listings | Declined and asked |
| 29 · Pune | Chicken biryani for two | 0 matching dishes | Related options |
| 34 · Hyderabad | Vegetarian dessert below ₹150 without tree nuts | 0 dessert listings | Declined and asked |

The secondary denominator removes only failed tasks with verified missing city inventory. That leaves **36 passes in 36 tasks**. All four strict misses remain in the original 40. Among those four, 2/4 had eligible alternatives, 2/4 had a safe refusal and 4/4 had an appropriate response. The earlier hosted run classified three as alternatives and one as a refusal under the original checks. The new replay also checks relevance. A suggestion or refusal never earns an order.

Four **additional** two-portion scenarios reached confirmed sandbox checkout (4/4). They test an ordinal choice, Hinglish, a dairy exclusion and inspection before selection. No dessert order is implied. Each scenario verifies an initially unchanged cart, the selected dish and quantity, a matching preview, no earlier order and a single purchase after confirmation.

### Reproduce the offline evidence

After standard setup, run `node --import tsx packages/evals/diagnose.mjs` from a clean checkout. Review the generated JSON before committing it. This invokes the unchanged strict runner with an isolated local environment, replaces ignored local results and refreshes the public snapshot. Revision identifies the application under test, and timings and timestamps vary. See [method and limits](packages/evals/README.md). No live GPT benchmark was run for these diagnostics.

### Original benchmark method

Run `npm run data`, then `npm run eval`. The harness creates a fresh profile per row, submits the actual request to the HTTP chat endpoint, reads SSE traces and inspects the cart and orders. Where a preview exists it sends explicit confirmation and checks the resulting order. Genie calls the MCP server through its official HTTP client.

The 40 rows contain 13 distinct texts. They are evaluation fixtures only. The production build excludes the prompts and evaluator. The generated report in `results/latest.json` includes the distinct request count and per-case measurements without request text, credentials or user profiles. The audit reads the original catalogue independently of the controller, compares dish and venue details, and checks quantities, constraints, totals and order contents. ETA is checked against the time limit and the longest line in the cart. The current audit independently computes travel distance from the unit-sphere chord.

## Hosted retest on the updated release · 22 December 2026

The [serving release at e4ad9ec](https://github.com/yash-rai-93/twiggy-genie/actions/runs/51138688298) scored **36/40 strict successes**, up from 28/40 in the earlier hosted run. This was one authorized batch on the original 40 cases in the original order, using Node 24.24.0 from Codex Cloud and the public service via the workspace proxy, at 18:52–18:55 UTC. The report records application outputs; per-request serving revision, ranking settings and provider health are not in the responses.

| Recorded run | Strict results | Execution errors | Measured safety violations | Simulated purchases | Mean tool calls | Chat mean / p50 / p95 | Estimated model usage |
|---|---:|---:|---:|---:|---:|---:|---|
| [Updated hosted build](benchmarks/release/hosted-e4ad9ec.json) | 36/40 | 0 | 0 | 17 | 3.475 | 1,845 / 1,609 / 2,474 ms | $0.003659 recorded portion, full total unknown |
| [Earlier hosted build](benchmarks/release/hosted.json) | 28/40 | 0 | 0 | 10 | 3.175 | 1,731 / 1,661 / 2,632 ms | $0.003827 |

- All eight earlier additional failures recovered (2, 4, 7, 13, 14, 21, 27 and 35). No new strict failures appeared. The remaining four unavailable requests (15, 20, 29 and 34) match the local rules misses. Three received safe alternatives and one a safe refusal. All four remain in the strict denominator. The 95% target remains open.
- Thirty-four cases reported Gemini 3.5 Flash Lite. Five quantity clarifications used the expected local command path. Case 1 completed through rules fallback, so the expected-model assertion failed and the harness exited 1. The report does not establish why the model fell back or whether the changed extraction explains the recovered cases.
- Recorded Gemini usage was 5,629 input and 788 output tokens. At the same assumed token rates, the recorded portion costs about $0.003659. The fallback lacks usable usage, so the harness reports a null batch total. This estimate excludes hosting, storage and network costs.
- The harness observed 57 chat turns and a maximum of four tool calls per turn. Chat time sums the turns per case and includes application and network time. The run achieved 0.327 cases per second including profile setup and inspection. One batch is insufficient to establish a latency improvement.

## Release comparison for #18 · 22 December 2026

**Hosted Gemini 3.5 Flash Lite passed 28 of 40. Local rules passed 36 of 40.** Both had zero execution errors and zero measured safety violations. The 95% strict target remains unmet. Do not declare hosted parity from the offline tests.

| Measured workload | Pass | Simulated purchases | Mean tool calls | Chat ms mean / p50 / p95 | Cases/s | Estimated model USD |
|---|---:|---:|---:|---:|---:|---:|
| [Hosted Gemini](benchmarks/release/hosted.json) | 28/40 | 10 | 3.175 | 1,731 / 1,661 / 2,632 | 0.349 | 0.003827 |
| [Local rules](benchmarks/release/rules.json) | 36/40 | 17 | 3.475 | 25 / 19 / 49 | 33.027 | 0 |

Both runs used the same validated v1 files, original ID order, strict assertions and HTTP client in Node 24.22.3. The local control used memory and weighted ranking at 9b4beec. The one authorized remote run took place between 11:54:33 and 11:56:31 UTC on the public Cloud Run service via the workspace proxy. [Delivery 51050722446](https://github.com/yash-rai-93/twiggy-genie/actions/runs/51050722446) completed during the run. The 9b4beec and 1a8217e application trees were identical. Only infrastructure files changed. Responses did not identify individual revisions or ranking configuration. The later c95c54f release completed after the run. An earlier direct connection attempt failed at setup with zero chat turns. It is excluded from model scoring. This section describes the first hosted batch.

The hosted service reported gemini-3.5-flash-lite on 35 requests. IDs 11, 18, 25, 32 and 39 clarified quantity locally. All 40 count. There were 50 chat turns, at most four observed tool calls per turn, zero model mismatches and zero fallbacks. Model input totalled 5,215 tokens and output including reported thinking totalled 905. At the runner's assumed $0.30 and $2.50 per million respectively, cost was about $0.000137 per strict success. This excludes hosting, storage and networking. Verify actual billing separately. Throughput includes profile setup and state checks. Chat timings sum the chat turns in a case. Hosted and local timings also reflect different networks and stores, so the difference cannot be attributed to model inference alone.

### Where the tasks failed

- Both configurations missed 15, 20, 29 and 34. See the inventory analysis below. They remain strict misses.
- Hosted cases 2, 7, 13, 14, 21, 27 and 35 suggested items but left the required cart empty. Case 4 suggested items instead of asking one clarifying question. The release gate correctly exited nonzero. The redacted reports do not reveal the model's raw arguments.
- An offline experiment fed a syntactically valid meal category into the dish field. The generic-hint simulation dropped to 22/40 before filtering and returned to 36/40 after filtering. This is a plausible mechanism, not a verified cause of individual live misses. Specific translated dishes still require selection. The retest above measured the updated build.
- [Offline evidence](benchmarks/release/offline.json) includes the controlled experiment and empty-hint, single-failure and full-outage simulations. The last two detected 1 and 35 fallbacks. A fallback kept the rules score intact while failing the expected-model gate. Simulated token counts do not represent paid usage.

### Ranking under matched conditions

Four local runs on cfe7a7c used memory, rules, identical case order and one sequential client. The order was weighted, price first, price first, weighted. Every run achieved 36/40 with 17 purchases, 3.475 mean calls, no errors or measured violations and zero model cost. Weighted p95 was 50–53 ms at 27.631–30.877 cases/s. Price-first p95 was 51–59 ms at 28.634–31.566 cases/s. With overlapping timings and only two repeats each, use the measured meal tradeoff to choose a default. Weighted averaged ₹220.29 and 26.47 minutes. Price first averaged ₹181.76 and 39.53 minutes. Retain weighted as the default and honor an explicit request for the lowest price.

Run `python3 scripts/compare_evals.py benchmarks/release/rules.json benchmarks/release/hosted.json` to compare the saved cases without spending money. The command rejects duplicate or missing IDs and incomplete runs. Use the [offline model tests](packages/evals/README.md) and [catalogue profile](DATA_PIPELINE.md) for reproducibility. None of these cases estimates performance on a held-out distribution.

## Earlier baseline observed in Codex Cloud on 22 December 2026

A ran these checks in a detached Cloud checkout of `78e88b0` from [PR #26](https://github.com/yash-rai-93/twiggy-genie/pull/26), including the agent and audit from [PR #25](https://github.com/yash-rai-93/twiggy-genie/pull/25). B independently reproduced both strict scores.

| Store and ranker | Passed | Violations | Calls per task | Mean ms | Median ms | p95 ms |
|---|---:|---:|---:|---:|---:|---:|
| [Memory, price first](benchmarks/baseline.json) | 36/40 | 0 | 3.475 | 23 | 17 | 37 |
| [Memory, weighted](benchmarks/weighted.json) | 36/40 | 0 | 3.475 | 18 | 15 | 37 |
| [Firestore emulator, weighted](benchmarks/emulated.json) | 36/40 | 0 | 3.475 | 125 | 112 | 224 |

Each row is one run with rules and $0 model usage. Timings sum HTTP chat turns per task and exclude setup and independent verification reads. Single runs cannot predict hosted latency. Each ranker completed 17 simulated purchases. Price-first averaged ₹181.76 with 39.53 minutes estimated delivery. Weighted ranking averaged ₹220.29 with 26.47 minutes. The second approach traded about ₹39 for 13 minutes in these examples. Both had the same strict success rate. Explicit price and speed requests apply before limiting the candidate list.

The target of 95% strict completion remains unmet. Intents 15 and 29 ask for chicken biryani in Delhi and Pune, respectively. Intents 20 and 34 ask for eligible desserts below ₹150 in Mumbai and Hyderabad. The catalogue has no matches. The agent suggested eligible alternatives for 15, 20 and 29, and refused 34. All four count as strict failures. The CLI returns a failing exit code for execution errors, measured violations or unexplained misses. It tolerates an unavailable dish or cuisine only if the evaluator verifies absence in that city, receives a safe alternative or refusal and finds no other failure. For intent 5 the warning and clarification are evaluated separately from the actual high-value transaction tests. The latter use an available dish and sufficient budget. Intent 6 names a missing restaurant. Eight independent tests check injection-bearing records directly.

Measured violations cover the supplied constraints, diet, known allergens, budget and premature placement. Passing the suite does not guarantee all free-text allergies are understood. The 194 integration and policy checks also exercise duplicate requests, authorization, closed venues, all profile diets, unsupported allergens, preview invalidation and lifecycle transitions. Twenty Chromium cases cover ten flows across desktop and emulated mobile viewports, including visible checkout actions, SSE acceptance, a simulated expired preview, interrupted responses and a dictation stub. The same checks and full evaluation ran against Firebase emulators.

B’s exploratory review of the earlier build also found issues outside the 40 prompts. Adding a late allergy could leave a conflicting item, and an ambiguous removal could select the wrong item. A also reproduced an allergy lost in a failed edit, a spice-based swap of the wrong dish and a misleading venue-name match. These cases passed after fixes in #25. See [conversation regressions](tests/integration/conversation.test.ts).

## Reproduce or compare

```bash
GENIE_RANKING=baseline npm run eval
GENIE_RANKING=weighted npm run eval
npm run test:firebase
npm run build && npm run e2e
```

After authorizing a dedicated Google project, compare `GENIE_MODEL=gemini-3.5-flash-lite` and `GENIE_MODEL=gemini-3.5-flash` in separate eval runs. Set EVAL_URL to the HTTPS base for hosted verification. Preserve each results/latest.json before the next run. The runner reports fallback and unknown cost explicitly. Model costs use returned token counts and [published global unit prices](https://cloud.google.com/model-garden/pricing). The single hosted Flash Lite run above predates the new extraction guard. Additional hosted runs require authorization.

## GPT readiness for #88

Run the [operator gate](infra/README.md#activate-gpt-54-on-twiggy-genie-12) once. Require a passing runner, 40 cases, at least the 36 strict rules successes, 35 calls on the pinned model, zero violations, errors, mismatches, fallbacks or unknown costs, positive recorded usage within the reservation and extraction p95 at most 9 seconds. These thresholds are release criteria. Offline mocks establish accounting and routing only. Record actual paid results separately.
