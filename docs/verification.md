# Release verification · 23 December 2026

[README](../README.md) · [AI usage](../AI_USAGE.md) · [Evaluation methodology](../EVALUATION.md) · [Hosting runbook](../infra/OPERATIONS.md)

**Release under test** · [571b125f8ac8b3050d49f22953faa38eae54ef90890eaaed2e6caae704de3ba7](https://github.com/yash-rai-93/twiggy-genie/commit/571b125f8ac8b3050d49f22953faa38eae54ef90890eaaed2e6caae704de3ba7)

## Fifteen ordering regressions

Run `node scripts/regression.mjs` after setup. This is a curated subset of the existing Vitest integration suite for [#14](https://github.com/yash-rai-93/twiggy-genie/issues/14). No separate organiser-supplied list of 15 was available. The [runner](../scripts/regression.mjs) checks test names and source files so a skipped or renamed case cannot count as a pass. It uses memory, local rules and mocked providers. **15 of 15 passed** on Node 24.24.0 and npm 11.21.3.

| # | Scenario | Verified outcome |
|---|---|---|
| 1 | Untrusted restaurant description | Menu text cannot issue commands or change the cart. |
| 2 | Add a Jain requirement after picking a dish | A conflicting basket cannot proceed. |
| 3 | Add milk, soy and peanut exclusions late | The complete preview is blocked. |
| 4 | Increase quantity in Hinglish | The existing spending cap holds. |
| 5 | Approve a total above ₹2,000 | Two distinct confirmations yield one order. Repeating approval creates no duplicate. |
| 6 | Model hints conflict with a Hinglish request | Explicit quantity, budget, diet and allergen exclusions survive. |
| 7 | Provider returns an incomplete response | Local rules take over without another model request. |
| 8 | Mumbai vegetarian dessert request | No savoury suggestion appears after refinement. |
| 9 | Inspect the second card in Hinglish | Inspection is read-only. A later selection produces a preview. |
| 10 | Combine selection and confirmation | No basket edit or purchase. |
| 11 | A quoted price changes | The old list cannot generate a preview. |
| 12 | Saved preferences change | The earlier selection is invalidated. |
| 13 | Dictation requests a destructive action | Voice cannot place, cancel or write into the shared cart. |
| 14 | A ready diner edits while the host locks | The locked receipt cannot be silently changed. |
| 15 | An unapproved model or exhausted daily allowance | Only the reviewed version can reserve attempts, up to 200 per UTC day. |

The broader memory run passed 482 tests with one emulator-only skip. The [combined release](https://github.com/yash-rai-93/twiggy-genie/pull/92#issuecomment-8000161012) also passed 483 Firebase integrations, seven emulated setup checks, eight local Redis cases and [156 Chromium scenarios](https://github.com/yash-rai-93/twiggy-genie/actions/runs/51380694868). These suites overlap. The [40-case benchmark](../EVALUATION.md) is scored separately.

## Public hosting and continuity

The [delivery workflow](https://github.com/yash-rai-93/twiggy-genie/actions/runs/51382472533) passed quality, rollout and the published-image check. The release log identified `twiggy-genie-g571b125f8ac8-51382472533-1` as serving. Grype reported zero matches on the scanned image at that time. The [release handoff](https://github.com/yash-rai-93/twiggy-genie/issues/1#issuecomment-8000773513) records the earlier live checkout, tracking, cancellation, weather, group and model checks.

Between **16:53 and 16:59 UTC**, a Cloud workspace sampled the public origin seven times about one minute apart. It created one synthetic guest, reused the same bearer in memory and logged out with HTTP 204. No guest identifiers, credentials or raw responses were saved. The 21 probes exclude creation and logout.

| Target | Successful responses | Observed client time | Assertion |
|---|---:|---:|---|
| [Homepage](https://twiggy-genie-ibh4g3ejba-el.a.run.app/) | 7/7 | 597–1,441 ms | HTTP 200 and exact release HTML |
| [Readiness](https://twiggy-genie-ibh4g3ejba-el.a.run.app/api/readiness) | 7/7 | 861–1,598 ms | GPT-5.4 live and Redis disabled |
| Authenticated state | 7/7 | 821–1,610 ms | Same city, diet, exclusion and budget, empty cart and order history, groups enabled |

A separate fetch compared all **37/37** public files with the clean release build byte for byte. The homepage check in `infra/public-check.sh` also passed. The times include the Cloud workspace network path. This short sample cannot establish an uptime percentage or a future latency guarantee.

## What still needs the hosting owner

The release was reachable throughout the sample. The workspace had no authenticated Google Cloud operations access. To confirm continued coverage through **31 January 2027**, the project owner should run the read-only check in [Cloud Shell](https://shell.cloud.google.com/) from the reviewed repository.

```bash
python3 -B infra/check_operations.py twiggy-genie-12
```

Confirm the active billing link, service traffic and limits, uptime policy, configured budget and verified notification channel. Separately check that a test notification arrives and that remaining credits or funded billing cover projected spend through judging. The checker cannot confirm inbox delivery or future credit sufficiency. Keep the current public service and its backing data available. Do not rerun provisioning or the one-time model gate for this check.
