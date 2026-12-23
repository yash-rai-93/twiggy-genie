# Frontend verification for #42

## Selection and public evidence · #90 and #91

The ordering workspace uses the same streamed reply for cards and conversational choices. Cards explain the relationship and display servings, line price, restaurant, diet and ETA. Inspection leaves the cart unchanged. Selection checks the current list before preview. Purchase remains a separate confirmation.

Results links to the public replay. Search by case, city, dish, diet or exclusion, filter by outcome, navigate by keyboard and expand the availability counts. Compare recorded Gemini and local rules evidence and download sanitised JSON without creating a guest. Below 981 px the evidence panel follows the case list. The case grid uses five columns on small screens. Animations respect reduced motion. Regression scenarios cover keyboard selection, empty search, viewport overflow down to 320 px, the download and absence of API traffic.

## Release checks for #42 and #66 · 23 December 2026

### Public service

[Delivery 51248881434](https://github.com/yash-rai-93/twiggy-genie/actions/runs/51248881434) passed quality, rollout and published image verification. The public entry script matched the local production build of `574e6a5`. The following is one fresh 390 × 844 Chromium session with reduced motion and synthetic speech input and output.

- Home made no API calls. From **Start an order**, the composer appeared after 2.48 seconds and the suggestions panel after 3.43 seconds. These single measurements include the Cloud workspace network path.
- At 10:20 IST, Bengaluru had 358 offers, no weather observation and a breakfast heading. **Show others** changed Medu Vada to Masala Dosa (Large). The versioned add succeeded.
- Hindi input “दो पाव भाजी तीन सौ के अंदर” produced an editable “do pav bhaji 300 ke andar”. “haan” disabled sending. I changed the draft to “review cart” and sent it explicitly. That single chat request carried the voice source without a confirmation ID. The preview matched the selected dish. Stop and replay worked on the Hindi synthesis stub. No orders were placed. Logout returned 204.
- State reported `groups_enabled=false` and no group entry appeared. Live weather, multi-user ordering, real microphones, native voices, physical phones and screen readers remain unverified.
- axe-core 4.14.1 reported no violations for the WCAG 2.0 and 2.1 A and AA tags on home, suggestions, voice review or checkout preview. None had horizontal page overflow.

### Local release candidate

The public results now distinguish [the recorded retest](benchmarks/release/hosted-e4ad9ec.json), earlier hosted run and local rules. The 36/40 score belongs to `e4ad9ec`. It does not measure this deployment. Case 1 used rules fallback and the report lacks the cause and full model cost. Run `node tests/evidence-data.mjs` to verify the aggregates offline. Use `--write` only to regenerate the checked snapshot after reviewing a recorded report.

In a disposable build combining this change with [#70](https://github.com/yash-rai-93/twiggy-genie/pull/70) at `9a84802`, 340 tests passed against Auth and Firestore emulators. Local axe checks with the same tags found no violations or page overflow on the results page, group setup, shared menu and host review at both 390 and 1366 pixels. These samples cover specific states and do not establish full accessibility compliance.

## Ordering motion follow-up to #55

Built on 4b998b4 for #42. The headline, painted underline and check pattern carry the public design into checkout. The hand-drawn cooking scene replaces the duplicate home image on the order screen. Dosa and vada pav now have their own SVGs. Other photos remain illustrative category images. The receipt and status animation use existing server state. See [motion rules](MOTION_GUIDELINES.md#ordering).

[Desktop](benchmarks/design/motion/welcome1366.webp) · [Phone](benchmarks/design/motion/welcome390.webp) · [Menu](benchmarks/design/motion/offers1366.webp) · [Cart animation](benchmarks/design/motion/throw1366.webp) · [Review](benchmarks/design/motion/receipt390.webp) · [Tracking](benchmarks/design/motion/ride390.webp)

- Production build, 290 integration cases and 57 Chromium cases passed. The latter include keyboard replay, denied cart writes, live acceptance, small-screen button visibility and reduced motion. All orders were simulated with local memory storage and rules.
- The screen audit covered nine routes at 375, 390, 768, 1024, 1440 and 1920 pixels with no overflow or reported failures. Local axe-core scans at 390 and 1440 covered ten views per width with no violations under the configured WCAG A and AA tags. Real phones, screen readers, other engines, hosted latency and deployment remain unverified here.
- The workspace bundle grew from 32,968 to 36,382 gzip bytes plus 2,557 bytes of lazy CSS. The entry bundle grew by 119 bytes of compressed JS and 178 bytes of compressed CSS. The empty cart no longer requests the 340,112-byte home illustration on direct entry.
- [Twelve fresh local contexts](benchmarks/design/motion/measurements.json) after the suite and [twelve under shared load](benchmarks/design/motion/shared.json) all kept the approval action reachable. Three-run medians in milliseconds follow. Timing depends on host load. This sample cannot establish a speedup. Follow up on the desktop startup time before release.

| Width | Ready | Preview | Ready under load | Preview under load |
|---|---:|---:|---:|---:|
| 1366 | 861 | 173 | 812 | 279 |
| 820 | 761 | 115 | 896 | 184 |
| 390 | 604 | 114 | 716 | 200 |
| 320 | 569 | 93 | 809 | 126 |

## Earlier redesign in #55

Base bd17143, incorporating #51 and #53. See [design and sitemap](DESIGN.md), [tool verification](FRONTEND_TOOLS.md), [motion](MOTION_GUIDELINES.md), [contracts](FRONTEND_BACKEND_CONTRACTS.md) and [demo](DEMO.md).

## Prioritized audit

| Priority | Observation at baseline | Change and evidence |
|---|---|---|
| P0 | Consent can be affected by navigation or interrupted responses. An accepted order must never be placed twice. | Preserve checkout IDs exclusively for the current, valid, visible preview. The private browser suite tests stale, empty and expired states, double approval, dropped committed response and cancellation. No automatic chat replay. |
| P1 | Root created a new guest before explaining the service. The API also served the Vite import named api.ts during local development. | Separate public home, explanation and results from lazy ordering. Narrow the dev proxy to /api/ paths and preserve the origin. Verified development guest POST and public flow without API traffic. |
| P1 | The homepage gave the empty cart a large column and placed typing after suggestions. No public illustration, workflow explanation or test results. | Original steam Genie, checker band, live composer before optional photos and public walkthrough. No invented sample prices. Separate the demonstration from real checkout. |
| P1 | Prior #42 check measured 3.54 to 1 for small white text on orange and 2.10 to 1 for focus on white. Reduced motion was missing. | Darker chilli, contrasting blue focus, labeled controls and suppressed transitions. Axe scans and keyboard checks below. |
| P1 | Failure at first load left an empty session. State reads could complete out of order. | Manual startup retry, shared state schemas, stale read suppression and aborting streams on unmount. Failed initial state recovers using the original guest. |
| P2 | A diner cannot retrieve earlier history beyond ten orders. | Clearly label the limit. Awaiting A on #54. No speculative API or inactive Load more button. |
| P2 | Generic heading label, competing small buttons, mismatched outlines and accent colors. | Unslop pass removed redundant label, consolidated semantic colors, gave prices aligned numerals, enlarged controls, simplified prompts and separated the public and in-session tasks. |

Hallmark audit and full redesign compared rendered pages at five sizes. The first audit flagged 103 mechanical failures. The final sweep found one handler-matching failure, 108 style suggestions and six warnings. The comparison checks source text. Three original inline handlers changed intentionally. Escape now closes the routed dialog, Home opens the public page and logout catches request failures before returning to the guest workspace. New view retains its separate clear-transcript action. The comparison also warns about different local URLs. Browser tests cover the behaviors. The heuristic count is not an accessibility score. The brief delegated selection, so all three concepts were evaluated without a separate approval pause.

[Three studies](benchmarks/design/concepts.webp) · [Before desktop](benchmarks/browser/1366-home.png) · [Before phone](benchmarks/browser/390-home.png)

| Screen | Desktop | Phone |
|---|---|---|
| Home | [1440](benchmarks/design/home1440.webp) | [390](benchmarks/design/home390.webp) |
| How it works | [1440](benchmarks/design/how1440.webp) | [390](benchmarks/design/how390.webp) |
| Evaluation | [1440](benchmarks/design/results1440.webp) | [390](benchmarks/design/results390.webp) |
| Order | [1440](benchmarks/design/order1440.webp) | [390](benchmarks/design/order390.webp) |
| Approval | See checkout.spec.ts for viewport and hit testing | [390](benchmarks/design/390-preview.webp) |

## Reproduce

Use the repository setup, then run the following with a clean local environment. No hosted requests are required. Keep the build directory unchanged throughout the browser run.

```sh
source scripts/runtime.sh
npm run data
npm run build
npm test
node tests/evidence-data.mjs
npm run e2e
node --import tsx tests/browser-evidence.mjs
STORE=memory GENIE_MODEL=rules PORT=3250 npm start
# Separate terminal in the same checkout
node tests/screen-audit.mjs
node tests/interaction-sample.mjs
```

The three private Chromium projects test at desktop, tablet and phone sizes, including one 320px override. The original 39 scenarios still exercise the ordering workspace. Four new tests per project cover public interaction without provisioning a guest, URL history and draft persistence, startup failure and keyboard navigation. Earlier runs found a test that typed before the previous dialog had closed and a chunk load failure when rebuilding during the suite. The history test waited for close and for the draft to enable Send, then passed nine consecutive runs. Run against one build at a time.

## Browser measurements

Node 24.24.0 and Chromium 156.0.8078.79 on Codex Cloud, local rules, memory, no throttling. One home load and eight route transitions at each width. All 54 checks passed without detected page or panel overflow, failed requests or console errors. [Screen results](benchmarks/design/screens.json) include cumulative values for the document. Only cold home loads are reported below. The observer sums unexpected shifts in a short sample. These are local lab observations.

| Width px | 375 | 390 | 768 | 1024 | 1440 | 1920 |
|---|---:|---:|---:|---:|---:|---:|
| Home LCP ms | 940 | 320 | 568 | 560 | 412 | 644 |
| Unexpected shift sum | 0.00129 | 0.00394 | 0.00004 | 0.00003 | 0.00002 | 0.00001 |

One walkthrough-to-preview interaction sample per width recorded 15 Event Timing entries each. Longest observed duration was 32 ms at 390 and 48 ms at 1440. These include events from the same interaction. No field INP, Lighthouse score, physical-device latency or sustained frame rate is claimed.

Public JS 323,815 bytes (106,123 gzip), guide 5,722 (2,531 gzip), workspace 111,721 (32,968 gzip), CSS 31,319 (8,220 gzip). The steam Genie WebP is 340,112 bytes and Fraunces is approximately 36 KB. The previous single JS bundle was 101,830 gzip. Ordering now loads 37,261 additional compressed JS bytes across initial and workspace chunks. Consider reducing motion and illustration weight after measuring on ordinary phones.

| Width | Earlier ready ms | Current ready ms | Earlier preview ms | Current preview ms |
|---|---:|---:|---:|---:|
| 1366 | 361 | 952 | 133 | 204 |
| 820 | 334 | 670 | 109 | 136 |
| 390 | 339 | 549 | 114 | 100 |
| 320 | 392 | 550 | 120 | 88 |

Medians of three fresh contexts per size in the [repeat after the suite](benchmarks/design/measurement.json), same harness and browser as the [earlier app](benchmarks/browser/baseline.json), updated Node and direct /#/order address. Ready includes fonts, guest and state. Preview starts at message entry. A [separate run with other checks active](benchmarks/design/measurement-shared.json) showed variation. Readiness regressed in both samples. The new workspace adds a lazy chunk request, but CPU load and different revisions make causal attribution uncertain. No duplicate initial guest, failed confirmation hit or overflow in the harness.

## Release decision

- PASS locally for build, TypeScript, production npm audit, 290 integration cases, 51 browser cases, evidence comparison and Prettier checks on the new and reformatted modules. The project has no standalone lint command.
- PASS for the automated accessibility sample. axe-core 4.14.1 ran WCAG A/AA tags through 2.2 on Home, How, Evaluation, Order, Account, MCP, Profile, Orders, Cart and preview at 390 and 1440. Zero reported violations. Automated scans cannot certify WCAG compliance.
- PARTIAL for release. Review 200% browser zoom, real screen readers, device microphones and touch, production asset caching and latency. Rehearse the final deployment with A before recording. No live model run, paid services or deployment for this UI change. #54 is optional.
