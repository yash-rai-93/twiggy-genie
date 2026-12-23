# Release evidence · 23 December 2026

## Release gates for #90 and #91

Require independently fetched and reviewed feature and combined heads, passing CI, unchanged fixtures and original scorer, 36/40 strict with zero measured violations or errors and 4/4 separate recovery journeys. Track the main workflow through its published-image scan. Match the serving revision to the merge and verify the deployed replay, guest profile, shared cart, MCP, weather, alternative selection, one confirmed sandbox purchase, tracking and cancellation. Keep the existing GPT-5.4 limit and disabled Redis state. No repeat of the one-time readiness allowance or hosted batch. Use the [handoff log](https://github.com/yash-rai-93/twiggy-genie/issues/1) for release evidence.

**Submission decision pending.** Latest verified release [v2.0.0](https://github.com/yash-rai-93/twiggy-genie/releases/tag/v2.0.0) at `c45ff97`. Recheck the final revision before submission. Use [#43](https://github.com/yash-rai-93/twiggy-genie/issues/43) for assignments and [#19](https://github.com/yash-rai-93/twiggy-genie/issues/19) for the twelve release gates.

## Deployment and verification

- [Cloud Run delivery and image check](https://github.com/yash-rai-93/twiggy-genie/actions/runs/51269841150) passed for `c45ff97`. The published image scan reported zero matches.
- [Live checks](https://github.com/yash-rai-93/twiggy-genie/issues/66#issuecomment-7983111111) verified fresh Open-Meteo readings across all six cities, two diners sharing one simulated ₹442 checkout, host-only history and separate personal carts. Redis remained disabled.
- The hosted 36/40 score below was measured on an earlier build. No new hosted batch is claimed for v2. The meal planner and MCP playground are subsequent development work.

## Earlier deployment on 22 December

- [Delivery for #60](https://github.com/yash-rai-93/twiggy-genie/actions/runs/51138688298) promoted `twiggy-genie-ge4ad9ecec458-51138688298-1`. Application checks passed with 293 integration and 69 Chromium cases. The [mobile check](https://github.com/yash-rai-93/twiggy-genie/pull/60#issuecomment-7963336332) expanded ten orders to twelve and reopened at ten. The [release checklist](https://github.com/yash-rai-93/twiggy-genie/issues/19#issuecomment-7963440367) covers all six cities and the complete simulated delivery stream.
- The post-deployment job failed before producing a vulnerability count. Docker exposed the index digest while the scanner expected an image configuration digest. Track verification in [#41](https://github.com/yash-rai-93/twiggy-genie/issues/41).
- The [hosted retest](https://github.com/yash-rai-93/twiggy-genie/issues/18#issuecomment-7963645966) scored 36/40 with 17 simulated purchases and no measured violations. One rules fallback completed the task but failed the expected-model check. Only the subset with usage data has a cost estimate.

## Earlier deployment evidence

- [Delivery for #56](https://github.com/yash-rai-93/twiggy-genie/actions/runs/51072521340) switched traffic to `twiggy-genie-gc5efef7f9d06-51072521340-1`. The previous revision was `twiggy-genie-g4b998b468c86-51067609551-1`. Quality checks passed with 290 integration cases, 57 Chromium cases and 36/40 strict local tasks with zero measured violations or errors.
- [Live verification](https://github.com/yash-rai-93/twiggy-genie/issues/19#issuecomment-7956329640) covered the public pages, guest navigation, mobile sandbox checkout and cancellation. Two synthetic accounts exercised all eight MCP tools, including denied cross-account actions, replay and extra approval above ₹2,000. Redis was disabled. [A reviewed #56 after merge](https://github.com/yash-rai-93/twiggy-genie/pull/56#issuecomment-7956251665).
- [Runtime verification at bd17143](https://github.com/yash-rai-93/twiggy-genie/issues/19#issuecomment-7950917007) covered 290 Firebase emulator cases, eight Redis checks, 15 infrastructure tests and a hosted Gemini turn. [Image scanning](https://github.com/yash-rai-93/twiggy-genie/issues/41#issuecomment-7950524901) covered a local build only. Verify the final registry digest separately.
- The earlier [hosted comparison](EVALUATION.md) measured 28/40 for Gemini 3.5 Flash Lite and 36/40 for local rules. The hosted batch predates the dish hint change. One successful turn cannot establish the new score.

## Earlier baseline at 9b4beec

- [Independent review of 99ead92](https://github.com/yash-rai-93/twiggy-genie/pull/39#issuecomment-7946792698) covers rollback, uncertain writes, SSE terminal events and credential conflicts. The 250 test cases passed separately in memory and with Firebase emulators. Eight disposable Redis cases and 20 Chromium scenarios passed. The cold restore used synthetic data.
- [Deployment](https://github.com/yash-rai-93/twiggy-genie/actions/runs/51031634183) served revision twiggy-genie-g9b4beec05871-51031634183-1. [Live checks](https://github.com/yash-rai-93/twiggy-genie/issues/38#issuecomment-7946962386) covered the authenticated SDK client, eight tools, replay, cross-user isolation, double approval, a Gemini 3.5 Flash Lite suggestion, parser errors and logout. Redis reported disabled.
- The rules run completed 36/40 strict tasks with zero measured violations. IDs 15, 20, 29 and 34 remain misses. No inference about hidden tests or full Gemini accuracy follows from this score.

## Audit by workstream

Each row asks whether the whole workstream has release evidence. A partial result can include many passing tests. This is a planning summary. A requirement-level readiness percentage awaits individual assessments in #43.

| ID | Owner | Status | Evidence and remaining acceptance check |
|---|---|---|---|
| 01 Architecture | A | PARTIAL | ARCHITECTURE.md and DECISIONS.md describe boundaries. Peer-check the diagrams against deployment. |
| 02 Frontend | B | PARTIAL | [Browser checks](FRONTEND_REPORT.md) cover desktop, tablet, mobile, keyboard and automated accessibility. Real devices and screen readers remain open. |
| 03 Backend | A | PARTIAL | Live tools passed. Repeat scoped credential and quota checks on the final candidate. |
| 04 Data | A/B | PARTIAL | #35 ingestion and emulator restore passed. Confirm retention and managed recovery scope. |
| 05 AI | B | PARTIAL | Hosted task success matched local rules on the retest. Investigate the fallback in #18. |
| 06 Security | A | PARTIAL | Consent, ownership and credential conflicts tested. The v2 published image check passed. Repeat on the submission revision. |
| 07 Infrastructure | A | PARTIAL | CD succeeded. Redis is deferred for cost. Confirm the serving revision and per-instance limits at submission. |
| 08 Reliability | A | PARTIAL | Tested local outages and rollback logic. Confirm recovery targets and document operational limits. |
| 09 Monitoring | A | BLOCKED | The operator ran the #17 checker. Alert delivery and actual spend still need operator evidence. |
| 10 QA | A/B | PARTIAL | Application CI and registry verification passed at c45ff97. Repeat after any release changes. |
| 11 Performance | A/B | PARTIAL | TESTING_REPORT.md covers synthetic runs. Recheck comparable before and after workloads. |
| 12 Privacy | A/B | PARTIAL | Token TTL enforced. Confirm retention, licence scope and model data boundaries. |
| 13 Documentation | A/B | PARTIAL | Repeat setup from a clean checkout. Check documented results against the final revision. |
| 14 Collaboration | A/B | PARTIAL | #55 received pre-merge review. Record the retrospective #56 exception and enforce pre-merge review going forward. |
| 15 Judging | B | PARTIAL | Rehearse the [demo](DEMO.md) and [code walkthrough](WALKTHROUGH.md) with backups under #42. |
| 16 Delivery | A | PARTIAL | Live checks passed. Confirm incognito access, all gates and continued hosting through 31 January. |

## Release decisions

**P0** No confirmed unresolved critical defect in the listed tests. Any cross-user access, unsafe addition, replayed placement, lost order or broken mandatory live workflow stops promotion. Record the reproducer privately when sensitive.

**P1** A verifies the final contracts, account limits, deployment, operational costs and recovery. B verifies agent regressions, model evidence, accessibility and the demo. Both review the opposite head. Check whether each pending item affects the official contract and document any accepted limitation.

**Conditional services** Redis remains optional to the ordering path. Require evidence of shared enforcement and public-menu isolation before declaring it active. No queues, managed workers or outbox are deployed. See [the workload decision](ASYNC_ARCHITECTURE.md). Queue-specific tests do not apply unless a worker is introduced.

## Walkthrough and submission

Map M1 to identity and user-scoped storage, M2 to commerce and lifecycle, M3 to the authenticated MCP client, M4 to edits and clarification, M5 to enforced constraints and M6 to reproducible evaluations. Demonstrate the first preview, a rejected replay and a second confirmation above ₹2,000. Explain an unavailable-dish failure and why the strict score includes it. Keep optional features separate. The entrant verifies the links, rehearses the 20-minute walkthrough and submits by 27 December at 11:59 PM IST.
