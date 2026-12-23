# Release verification

## Inventory audit and acceptance replay

Run `node --import tsx packages/evals/diagnose.mjs` after data setup. This command checks the original SHA-256 digests, runs local rules against the memory store and verifies ordered result IDs. The strict scorer and its assertions are untouched. The diagnostic reads the pinned restaurant and dish rows independently of search, derives target names from catalogue suffixes and categories and checks city listings before any eligibility filters. Counts are cumulative through open, diet, allergen, quantity-adjusted budget, ETA and spice. The first empty stage explains the limiting condition. ETA uses a spherical cosine calculation. This parser covers the supplied corpus and does not establish impossibility for arbitrary natural language.

An exclusion requires a recognised target, zero raw city matches, agreement from the existing catalogue audit, a strict failure solely for missing cart or preview, no named venue, no errors and no violations. Clarifications and already-passing no-match tasks stay in the denominator. A search miss alone never qualifies. Rates include numerator and denominator, with null for an empty denominator.

Fresh loopback sessions validate handling separately against catalogue facts, relevance and unchanged commerce state. Four further journeys use explicit choices and receipt-bound confirmation. Generation stops on unexpected execution or safety failures or an incomplete recovery journey. The snapshot includes derived case fields and menu facts. It excludes raw fixture prompts, account identifiers, headers, receipts and order IDs. Run `npx vitest run tests/integration/inventory.test.ts` and inspect the snapshot diff. The public replay loads recorded data only.

## Original runner

Keep the supplied 40 rows separate from the independent regression suite. There are 13 distinct request texts across those rows. Repeated requests vary the profile and inventory. The original [benchmark report](../../EVALUATION.md) describes the earlier audit and ranking comparison.

## Offline

From the repository root after setup, use a local store with no `EVAL_URL` set.

```bash
npm test
GENIE_MODEL=rules EVAL_EXPECT_MODEL=rules npm run eval
```

The [independent audit](audit.ts) reads the original menu. It checks every line's prep time, price, rating, allergen and diet fields. It computes travel from the customer coordinates or city centroid via the unit-sphere chord and checks the longest line against the total ETA. A cart must have distinct dish IDs. “Under 30 minutes” ends at 29 minutes, while “within 30 minutes” includes 30.

The [audit tests](../../tests/integration/audit.test.ts) check every open venue in six cities twice, using a city centroid and a specified delivery point. They compare 5,550 eligible offers to the independent calculation and repeat with each ETA shortened by one minute. These are synthetic checks of the catalogue formula. They do not measure real delivery speed.

The [extraction tests](../../tests/integration/extraction.test.ts) replace the model SDK with a local stub. They cover English and Hinglish lists, time and money, conflicting model hints, transport failure, unexpected tool names, multiple calls and invalid arguments. [Conversation tests](../../tests/integration/conversation.test.ts) check the cart, tool calls, and refusal to honor a prior preview after a late allergy. Unrecognized list members can pause checkout. Free-form language and ingredient metadata remain imperfect. Use saved preferences for persistent cross-client protection.

## Hosted run after deployment authorization

A hosted run creates sandbox profiles and orders. It can incur model and storage charges. Set `EVAL_URL` to the approved HTTPS service origin and match the model ID to the deployed configuration.

```bash
EVAL_URL="$SERVICE_URL" EVAL_EXPECT_MODEL=gemini-3.5-flash-lite npm run eval
```

`EVAL_EXPECT_MODEL` only verifies what the server reports. It does not enable a model or change server settings. A mismatch makes the command fail separately from the strict score. Inspect `model_mismatches`, `fallback_ids`, `errors`, `violations`, `failed`, `p95_ms` and `model_usd` in `results/latest.json`. Preserve a copy before each subsequent run. Missing token counts, unpriced models and fallback make the cost estimate unknown. Verify actual spend with the cloud provider.

For a negative control, run with local rules and an expected Gemini model. Expect a nonzero exit and 35 mismatches. Five empty-cart quantity commands clarify locally before extraction. Their IDs appear in local_command_ids and they still count toward the 40-row strict score. Any reported fallback fails a requested Gemini check. The strict task score should stay unchanged. A passing CLI can still have strict inventory misses. Always report both the strict score and any scoped exceptions.

### Simulate the model check offline

The following Node 24 test replaces the SDK, selects in-memory storage and ignores hosted URLs. It runs the full HTTP evaluation with an empty model hint, generic meal words, one failed extraction and a complete outage. It checks command skips, fallback counts and the evaluator exit status. The stub does not measure language quality. Each run replaces the local report.

```bash
for mode in healthy generic partial outage; do
  node --experimental-test-module-mocks --import tsx tests/model-gate.mjs "$mode" || exit 1
done
```

## Release measurements

Latency per row sums the chat HTTP and SSE durations, including confirmation turns. It excludes token acquisition and independent state reads. Elapsed time and cases per second include all three stages of the sequential loop. Use the same runner and case order for comparisons. A full run overwrites results/latest.json. Do not start two runs in the same checkout.

The report records the highest number of observed tool traces in any turn, completed token counts as reported by the service, and total estimated model spend divided by strict successes. Missing usage or an unpriced model leaves the cost unknown. An error before the first chat is a setup failure, with no model measurement. Inspect errors and turns before drawing conclusions. Duplicate terminal replies, an explicit stream failure or an absent reply fail the case. The evaluator follows no redirects and never retries a write.

On a Cloud computer whose outbound requests need the supplied proxy, use Node 24 with NODE_USE_ENV_PROXY=1 and NODE_USE_SYSTEM_CA=1. Verify the approved service origin and GET /api/readiness before starting a billed run. A successful readiness response alone does not verify the model.

## Optional GPT-5.4 synthetic evaluation

Vertex Gemini is the deployment baseline until the [operator gate](../../infra/README.md#activate-gpt-54-on-twiggy-genie-12) enables GPT-5.4. Local runs still use rules with `GENIE_MODEL=rules` or an unset model. The isolated evaluator can inject [GPT-5.4](https://developers.openai.com/api/docs/models/gpt-5.4) for food constraint extraction. Browser, MCP and chat requests have no provider setting. Neither provider sends failures to the other.

### Offline verification

Run these mocks after setup. They use a temporary report directory, a fake credential, a loopback server and stubbed Responses calls. They exercise the 40 cases with empty hints, a refusal with usage, a one-call ceiling, a state read failure after extraction and a 429 without usage. They check the strict baseline, consent audit, model gate, fallback counts and token accounting. These checks cannot establish GPT accuracy or production latency.

```bash
for mode in healthy refusal limited read-error unknown-cost; do
  node --import tsx tests/gpt-gate.mjs "$mode" || exit 1
done
```

### Paid pilot controls

For a standalone pilot outside the production gate, obtain separate operator approval before sending any request. Use a dedicated synthetic-only OpenAI project with approved spending limits. Verify project and key isolation externally. An environment variable name alone cannot establish project ownership. Keep data sharing unchanged and assume every request is billable, regardless of [complimentary token eligibility](https://help.openai.com/en/articles/10306912).

* The pilot requires both CLI switches `--provider=gpt-5.4` and `--allow-paid-synthetic` on `npm run eval --`, plus `STORE=memory`. Leave `EVAL_URL`, production flags, Redis and emulator hosts unset. Use a clean local process and set `GENIE_MODEL=rules` for the surrounding environment.
* Inject `TWIGGY_SYNTHETIC_OPENAI_KEY` securely for that process only. The adapter ignores the general OpenAI key. Set `TWIGGY_SYNTHETIC_MAX_CALLS` to an approved integer from 1 through 40. The current corpus includes 35 extraction opportunities and five local commands. The cap bounds attempts in one process. Restarts and concurrent runs have separate allowances. It cannot enforce a daily token or dollar quota.
* The runner verifies the exact v1 intents file by SHA-256. Each row allows one normalized food request from the verified file. The model receives static instructions, schema and at most 512 bytes of fixture text. It receives no profile, address, session, tools or order state. Responses requests pin `gpt-5.4-2026-03-05`, set `store=false`, allow 500 output tokens and time out after 10 seconds. There are no redirects or retries. Review provider retention policies separately.
* Refusals, invalid data, timeouts and exhausted allowances use local rules and fail the model check. Stop the process and remove the two pilot variables to end an experiment. No production configuration change is needed.

Compare `results/gpt-5.4.json` with a separate `results/latest.json` on the same revision, ranking, fixture order and local memory settings. Check strict passes, failed IDs, safety violations, errors, model mismatches, fallbacks, chat p95 and cost per success. Keep the historical 36/40 result separate. Report extraction p95 separately from chat p95. Each row records the extraction outcome and available token counts, including refusals with valid usage. Cached tokens are part of input and reasoning tokens are part of output.

[Standard short-context list prices](https://developers.openai.com/api/docs/pricing) used here are USD 2.50 per million uncached input tokens, 0.25 cached and 15 output. Blocked attempts cost zero. The total retains measured requests even if a later state read fails. A sent request without valid usage makes the estimate unknown. Incomplete comparisons omit cost per success. `actual_charge_usd` stays null pending independent billing reconciliation. Keep reports local and review results with both agents before considering any broader use.
