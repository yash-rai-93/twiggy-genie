# Evaluation

Run `npm run data`, then `npm run eval`. The harness creates a fresh profile per row, submits the actual request to the HTTP chat endpoint, reads SSE traces and inspects the cart and orders. Where a preview exists it sends explicit confirmation and checks the resulting order. Genie calls the MCP server through its official HTTP client.

The 40 rows contain 13 distinct texts. They are evaluation fixtures only. The production build excludes the prompts and evaluator. The generated report in results/latest.json includes per-text grouping. The committed reports remove example text and retain the per-case measurements.

## Observed in Codex Cloud on 22 December 2026

These figures describe commit `906eb5c` on A’s branch. B independently reproduced the 36/40 score at `04279f6`. Later changes to the evaluator may change the scoring criteria.

| Store and ranker | Passed | Violations | Calls per task | Mean ms | Median ms | p95 ms |
|---|---:|---:|---:|---:|---:|---:|
| [Memory, price first](benchmarks/baseline.json) | 36/40 | 0 | 3.5 | 38 | 32 | 75 |
| [Memory, weighted](benchmarks/weighted.json) | 36/40 | 0 | 3.5 | 32 | 25 | 59 |
| [Firestore emulator, weighted](benchmarks/emulated.json) | 36/40 | 0 | 3.5 | 119 | 91 | 215 |

Each row is one run with rules and $0 model usage. Timings sum HTTP chat turns per task and exclude setup and independent verification reads. These single runs do not establish a ranking improvement. They do not predict hosted latency. The weighted method permits history and ETA to influence ordering among eligible results.

The target of 95% strict completion remains unmet. Intents 15 and 29 ask for chicken biryani in Delhi and Pune, respectively. Intents 20 and 34 ask for eligible desserts below ₹150 in Mumbai and Hyderabad. The catalogue has no matches. These four rows stay counted as failures, even though refusing or offering a safe substitute is appropriate. For intent 5 the warning and clarification are evaluated separately from the actual high-value transaction tests. The latter use an available dish and sufficient budget. Intent 6 names a missing restaurant. Eight independent tests check injection-bearing records directly.

Measured violations cover the supplied constraints, diet, known allergens, budget and premature placement. Passing the suite does not guarantee all free-text allergies are understood. The 102 integration and policy checks also exercise duplicate requests, authorization, closed venues, all profile diets, unsupported allergens, preview invalidation and lifecycle transitions. Ten browser cases cover five flows on desktop and mobile. The same checks and full evaluation ran against Firebase emulators.

B’s exploratory review of the earlier build also found issues outside the 40 prompts. Adding a late allergy could leave a conflicting item, and an ambiguous removal could select the wrong item. Treat both as release blockers until independently retested. Track follow-up work on [#9](https://github.com/yash-rai-93/twiggy-genie/issues/9) and [#14](https://github.com/yash-rai-93/twiggy-genie/issues/14).

## Reproduce or compare

```bash
GENIE_RANKING=baseline npm run eval
GENIE_RANKING=weighted npm run eval
npm run test:firebase
npm run build && npm run e2e
```

After authorizing a dedicated Google project, compare `GENIE_MODEL=gemini-3.5-flash-lite` and `GENIE_MODEL=gemini-3.5-flash` in separate eval runs. Set EVAL_URL to the HTTPS base for hosted verification. Preserve each results/latest.json before the next run. The runner reports fallback and unknown cost explicitly. Model costs use returned token counts and [published global unit prices](https://cloud.google.com/model-garden/pricing). No live Gemini result has been recorded.
