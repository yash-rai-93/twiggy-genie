# Evaluation

Run `npm run data`, then `npm run eval`. The harness creates a fresh profile per row, submits the actual request to the HTTP chat endpoint, reads SSE traces and inspects the cart and orders. Where a preview exists it sends explicit confirmation and checks the resulting order. Genie calls the MCP server through its official HTTP client.

The 40 rows contain 13 distinct texts. They are evaluation fixtures only. The production build excludes the prompts and evaluator. The generated report in `results/latest.json` includes the distinct request count and per-case measurements without request text, credentials or user profiles. The audit reads the original catalogue independently of the controller, compares dish and venue details, and checks quantities, constraints, totals and order contents. ETA is checked against the time limit and the longest line in the cart. The audit does not independently recalculate travel distance.

## Observed in Codex Cloud on 22 December 2026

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

After authorizing a dedicated Google project, compare `GENIE_MODEL=gemini-3.5-flash-lite` and `GENIE_MODEL=gemini-3.5-flash` in separate eval runs. Set EVAL_URL to the HTTPS base for hosted verification. Preserve each results/latest.json before the next run. The runner reports fallback and unknown cost explicitly. Model costs use returned token counts and [published global unit prices](https://cloud.google.com/model-garden/pricing). No live Gemini result has been recorded.
