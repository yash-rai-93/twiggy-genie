# Release verification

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
