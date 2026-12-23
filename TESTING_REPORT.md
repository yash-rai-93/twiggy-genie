# Verification record

## Recovery and evidence · 23 December 2026

On Node 24.24.0 and npm 11.21.3 the Cloud workspace passed doctor, TypeScript, the production build, 482 memory tests (one emulator-only skip), all 483 Firebase integration tests, seven emulated setup checks and eight local Redis tests. Four mocked Gemini modes and five mocked GPT modes exercised provider success, degraded responses, spending limits and unavailable accounting. No provider gate or hosted evaluation ran against a paid endpoint. ShellCheck, offline operations, delivery tests, Terraform formatting, validation and 10 mocked Terraform tests covered the existing infrastructure.

The original rules runner returned 36/40 with no execution errors or measured violations. See [inventory evidence](EVALUATION.md) for the separate denominator and recovery checks. Six recovery browser checks and six targeted replay/MCP checks passed across desktop, tablet and mobile. The mobile export test initially exposed a hidden sidebar. The evidence panel now appears after the case list on narrow screens. Follow [#92](https://github.com/yash-rai-93/twiggy-genie/pull/92) for the final combined CI browser run and independent verdict.

# Sprint 1 verification · 22 December 2026

Code under test is B’s data and verification change on main `e61e76b` after #29 and #34. Node 24.22.3, npm 11.19.1, Python 3.12.14, Java 25 for Firebase. The pre-change main `a292238` passed 238 memory checks. The following tests ran locally with sandbox orders, no production load and no model charges.

| Status | Change or control | Evidence and limitation |
|---|---|---|
| PASS | Compatibility of `scripts/data.py` with build-time consumers | `npm run doctor`, `npm run data`, TypeScript and Vite build succeeded. The verified archive digest is c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f. Initial publication took 54 ms and a subsequent unchanged check took 65 ms, both using a cached ZIP. |
| PASS | Batch validation, recovery and redaction | `python3 -OB tests/catalogue_batch.py` ran 9 cases, all passing. They exercise four competing writers, mutation tests, late validation failure, marker rollback, retries and bounds. No live download outage was simulated outside stubs. |
| PASS | Store rollback, version conflict, API throttling and browser origin policy | `tests/integration/sprint-data.test.ts` adds four checks, including the Python suite as one check. All 242 passed in memory and with demo Firestore and Auth. At most one of two same-version edits committed. A failed callback preserved consent for one clean retry. The middleware test substituted a counting handler. No real accounts were needed to verify the 31st guest request returned 429. |
| PASS | Interface and checkout compatibility | Chromium desktop and emulated mobile, 20/20 per store. These do not test a physical microphone or a native mobile app. |
| PARTIAL | Rules quality | Both stores scored 36/40 with 17 purchases, zero execution errors, zero measured violations and no model mismatches. Missing inventory rows 15, 20, 29 and 34 remain strict failures. The 95% goal remains unmet. |
| PASS | Local recovery | `tests/sprint-recovery.py` and `tests/sprint-recovery.mjs` exported synthetic data and cold-imported it into a new local emulator. Verified one order worth ₹343, the expected dish, empty cart, no pending confirmation and no tokens. |
| PARTIAL | Managed recovery | Three original mock plans and the daily schedule example passed in an isolated Terraform copy. No paid backup was applied. [Migration plan](MIGRATION_PLAN.md) distinguishes emulator recovery from a real restore. |
| PASS | Deployment review within the mocked boundary | Seven delivery tests and three plans on #34, ShellCheck and actionlint passed. Five additional temporary CLI simulations used local built HTML for recovery. Correct setup succeeded, wrong HTML and duplicate or missing monitors blocked variable writes, mismatched readback failed. |
| FAIL | API error semantics | Guest POST with oversized JSON and authenticated plain-text chat both produced 500 on the baseline. See [#31](https://github.com/yash-rai-93/twiggy-genie/issues/31). These are outstanding defects, excluded from the passing regression counts. |
| PARTIAL | Dependency review | `npm audit --omit=dev` reported zero advisory entries. Full audit reported seven moderate entries in development tooling. No package or lockfile change. |

## Measured performance

`tests/sprint-performance.mjs` binds an ephemeral loopback HTTP service. Four clients each start with ten synthetic orders. Each phase warms up once per client and runs four lanes without think time. Store reads request ten recent orders, HTTP state includes authentication and serialization, and HTTP chat waits for a complete rules-based vegetarian suggestion through MCP and SSE. The script asserts response contents and stops on errors. Each table row is one measured phase on the updated branch. Percentiles use nearest rank.

| Store | Workload | n | p50 ms | p95 ms | p99 ms | Completed/s | Process CPU ms |
|---|---|---:|---:|---:|---:|---:|---:|
| Memory | Recent store | 200 | 0.16 | 0.30 | 2.29 | 17,333 | 14 |
| Memory | GET state | 200 | 4.94 | 10.92 | 15.09 | 630 | 395 |
| Memory | POST chat | 80 | 52.49 | 115.84 | 125.08 | 64 | 1,602 |
| Emulator | Recent store | 200 | 23.29 | 36.41 | 48.40 | 165 | 1,269 |
| Emulator | GET state | 200 | 24.32 | 46.86 | 53.49 | 143 | 1,502 |
| Emulator | POST chat | 80 | 104.26 | 129.45 | 136.02 | 37 | 2,577 |

Peak Node RSS was 267 MiB in memory and 357 MiB against the emulator. CPU includes client and service and excludes the Java process. The shared environment also ran other checks. The first run on the earlier base measured emulator p95 of 77.85 ms for state and 239.23 ms for chat. Do not attribute the difference to a code optimization. With 80 observations p99 equals the maximum. No inference about GCP capacity, regional latency, live model processing, production query plans or an SLO is supported.

## Reproduce

Use the [development setup](DEVELOPMENT.md) in a clean checkout. Ensure no emulator instance is running before each standalone drill.

```bash
unset EVAL_URL FIRESTORE_EMULATOR_HOST FIREBASE_AUTH_EMULATOR_HOST
export GENIE_MODEL=rules EVAL_EXPECT_MODEL=rules STORE=memory
npm run doctor
npm run data
python3 -OB tests/catalogue_batch.py
npm run build
npm test
npm run eval
npm run e2e
node --import tsx tests/sprint-performance.mjs
export JAVA_HOME="$PWD/.cache/jre25"
export PATH="$JAVA_HOME/bin:$PATH"
npx firebase emulators:exec --project demo-twiggy --only auth,firestore 'npm test && npm run eval && node --import tsx tests/sprint-performance.mjs && npm run e2e'
python3 tests/sprint-recovery.py
```

The emulator host selects Firestore in `Store` even with STORE=memory. The subsequent [Redis suite](REDIS_DESIGN.md) covers outages separately. Queue replay remains **NOT APPLICABLE**. Hosted authentication, MCP, live model comparison, alert delivery and actual restore remain open. Use the [release instructions](packages/evals/README.md) only on an authorized endpoint.

## Redis verification for #36

Tests used a disposable authenticated Redis 7.2.12 on loopback and synthetic users. No cloud resources were created.

| Check | Result |
|---|---|
| npm run test:redis | 8/8 passed, including 30 allowed and 10 throttled requests across two replicas |
| npm test | 243/243 passed both with memory alone and with Redis plus Auth and Firestore emulators |
| npm run eval | Both rule-based runs scored 36/40 with zero errors and zero measured safety violations. The same four cases missed in both runs |
| npm run e2e | 20/20 passed in memory and 20/20 with Redis and both emulators |
| Terraform validation and tests | Five mocked plans passed, covering the default and opt-in configurations |
| Delivery scripts | Seven offline tests passed |

Use a fresh disposable Redis instance for the browser suite or wait for the 60-second quota window to expire between suites. The first combined run reused the preceding suites’ loopback quota and two browser launches received HTTP 429 for guest creation. With a fresh instance, all browser cases passed unchanged and Redis recorded 396 rate-limit script calls and two shared menu entries. No limit was raised or disabled. These tests do not verify hosted networking, production latency or actual alert delivery.

## Release experience baseline · #42

The [demo guide](DEMO.md) describes the flow tested with synthetic accounts. The first 20-case desktop/phone run passed at c95c54f. The expanded suite at 0ec02d5 plus the browser tests in this PR passed 39/39 across desktop, tablet and phone. Each case starts in a fresh, nonpersistent Chromium context. These are local production assets, in-memory state and rule extraction. The hosted model and Redis were not used by these tests. No visual redesign is included.

### Reproduce

Run `npm run data`, `npm run build`, `npm run e2e`, then `node --import tsx tests/browser-evidence.mjs`. Each Playwright project now uses its own in-memory server on ports 3131–3133. On a single shared server, the expanded suite can exceed 30 guest sessions per minute on fast runners. The first CI run timed out awaiting mobile session setup after 38 other cases passed. Rate limits are unchanged. If explicitly testing shared Redis, run one project at a time with a fresh disposable instance or an expired quota window between projects. The evidence runner uses a separate ephemeral loopback service, a fixed browser process, reduced motion preference and three new browser contexts per width. It writes per-run measurements and synthetic screenshots under results/browser. Capture the same conditions again after changing the UI.

[Baseline measurements](benchmarks/browser/baseline.json) were collected at f7a4153, before the agent-only #50 change. Node 24.22.3, Chromium 156.0.8078.79, no CPU or network throttling. Both builds produced the same UI asset names. The JavaScript payload measured 334,541 bytes (101,830 gzip) and CSS 18,703 (5,526 gzip). Gzip is computed locally. These numbers exclude photos, fonts, HTTP headers and server time.

| CSS viewport | Median ready ms | Median preview ms | Visual sample |
|---|---:|---:|---|
| 1366 × 820 | 361 | 133 | [Home](benchmarks/browser/1366-home.png) |
| 820 × 1180 | 334 | 109 | [Checkout](benchmarks/browser/820-preview.png) |
| 390 × 844 | 339 | 114 | [Home](benchmarks/browser/390-home.png) |
| 320 × 640 | 392 | 120 | [Checkout](benchmarks/browser/320-preview.png) |

Ready includes navigation, initial state, visible message box and fonts. Preview covers filling the input through a visible confirmation button, including automation overhead. All twelve contexts made one guest request, one initial state read, one chat POST and one subsequent state read. No horizontal page overflow or blocked confirmation hit target appeared. The measurement scrolls the button into view. A separate checkout regression verifies unassisted visibility. Three samples per size cannot establish real-device tail latency or field Web Vitals.

### Release checks

Each assertion has a specific boundary. Pending manual checks are unscored. A passing browser test does not establish WCAG conformance.

| ID | Result | Evidence and next action | Owner / severity / effort |
|---|---|---|---|
| UX1 | PASS | The same checkout, expiry, empty cart, double approval, unseen preview, Hinglish and tracking tests run on all three browser projects. | B · P0 · automated |
| UX2 | PASS | Tab to Preferences, Enter, named dialog, focused close, Escape and focus return. Save city, reload and verify the saved selection. | B · P1 · automated |
| UX3 | PASS | Intercept a committed placement before the browser sees the result. Require one write, one order, an empty cart and removal of the old action. Disconnect before chat and check the polite announcement and absence of replay. | B · P0 · automated |
| UX4 | FAIL | White small text over the base primary orange #f05223 measures 3.54 to 1. The focus outline #ff9876 on white measures 2.10 to 1. Use a darker foreground or fill and check each state against 4.5 to 1 for normal text and 3 to 1 for focus. Checkout uses the darker #c33e12 at 5.23 to 1. | B · P1 · small after design selection |
| UX5 | PARTIAL | Chromium exposes polite live regions, dialog names and status messages. The tablet project emulates reduced motion. Short CSS transitions remain. Recheck motion, 200% browser zoom, actual screen-reader speech and physical touch targets on the approved design. | B · P1 · medium, needs devices and final design |
| UX6 | PENDING | Repeat the baseline on the approved redesign. Rehearse the final hosted URL in a private window with A and record a labelled fallback. | B and A · P1 · medium, needs approved release |

Among the four fully assessed groups, three passed and one failed. UX5 and UX6 are excluded from that count. The earlier Sprint 1 HTTP 500 findings above were subsequently resolved in #39. See [release readiness](PRODUCTION_READINESS.md) for the wider release decision.
