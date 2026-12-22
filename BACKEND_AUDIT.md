# Backend audit · Sprint 1

Scope is the public main tree at `a292238` (22 December 2026) plus the data changes on this branch. [Verification](TESTING_REPORT.md) distinguishes memory, demo emulators, mocks and unverified production behavior. PASS requires a check against the indicated boundary. PARTIAL means a remaining gap or unverified dependency. FAIL means an observed defect or missing required control. NOT APPLICABLE means the stack or workload does not use that mechanism.

The later [Redis change](REDIS_DESIGN.md) adds opt-in shared quotas, an internal loopback bucket per process and a bounded SIGTERM drain. The following findings describe the audited baseline. Account-level spending controls remain open.

## Order of work

No demonstrated P0 loss of production data or authorization failure was found in the checks run. This is a scoped assessment. Treat any accepted duplicate purchase, leaked credential or production data corruption as a stop-release P0. Stop new traffic, preserve evidence and reconcile order IDs before resuming.

| Priority and status | Evidence | Decision and owner |
|---|---|---|
| P1 FAIL at baseline | `scripts/data.py` used removable assertions and wrote each file before validating the next. | [#30](https://github.com/yash-rai-93/twiggy-genie/issues/30) B validates the entire batch and stages publication. See [data audit](DATA_ENGINEERING_AUDIT.md). |
| P1 FAIL | With `createApp(undefined, genie)`, a 25,000-character JSON guest field returned 500 instead of 413. A signed-in text/plain chat returned 500 instead of 415. `apps/server/app.ts` parses before API headers, dereferences req.body.message and flattens exceptions. | [#31](https://github.com/yash-rai-93/twiggy-genie/issues/31) A should map parser errors, validate chat envelopes and return safe, typed errors before streaming. |
| P1 PARTIAL | `apps/server/store.ts` fresh creates the account and then issues its token separately. Guest/eval records outlive token expiry. | [#32](https://github.com/yash-rai-93/twiggy-genie/issues/32) A should commit the two Firestore creates together and agree on retention and recovery before deletion. |
| P1 PARTIAL | `apps/server/app.ts` limits IPs per process. Chat opens a loopback MCP connection, so unrelated users on a replica share the internal IP budget. Per-instance throttling cannot cap aggregate paid model usage. | A should measure 429s by route and enforce authenticated per-user budgets before paid scaling. [Redis assessment](REDIS_DESIGN.md). |
| P2 PARTIAL | `apps/server/main.ts` listens immediately with no explicit termination handler. Cloud Run JSON turn logs omit correlation, transport latency and final error category. | A should validate port, project and store at startup, reject new traffic on SIGTERM, bound stream drain and stop the listener. Correlate requests and traces without bodies or identities. |
| P2 PARTIAL | `npm audit --omit=dev` found 0 known production findings. Full audit returned 7 moderate dependency entries including firebase-tools and transitive packages. | A owns dependency changes. Test a supported CLI upgrade and re-run the emulator suite. Avoid forced lockfile rewrites. |

## Architecture and contracts

| Status | Finding and verification |
|---|---|
| PASS | The modular monolith builds. Express accepts an injected Store and agent. The HTTP tests exercise the MCP client, Zod tool input/output boundary, commerce and catalogue together. The planner and MCP module import server types only, without a runtime dependency back to the app. |
| PARTIAL | `apps/server/app.ts` mixes auth, rate limits, stream orchestration, chat locking and route declarations. Extract lifecycle and middleware factories as their contracts change. `.env.example` describes configuration but there is no single validated configuration module. |
| PASS | `packages/contracts/index.ts` and `packages/mcp-server/index.ts` validate the eight tools. Search tests cover bounded filtering and sort before limits. Cart versions and confirmation IDs prevent stale previews and duplicate checkout. |
| PARTIAL | [API_SPEC.md](API_SPEC.md) and executable tool schemas define the current single client generation. HTTP envelopes and all SSE outputs lack equivalent exhaustive validation. No OpenAPI artifact or public version negotiation for the web routes. Generate from the integration lead’s schemas before adding external REST clients. Keep existing routes compatible. |
| PARTIAL | State reads cap order history at ten. There is no next-page cursor. Direct lookup covers older IDs. Add a stable timestamp plus document ID cursor only for a history screen. A lost additive cart response must be reconciled with state first. Require expected_version for repeatable edits. Confirmation IDs prevent a second order but do not retrieve the original result. |
| PARTIAL | Auth and model calls have 10 s timeouts. MCP, Firestore and the overall SSE turn lack a shared cancellation deadline. A 90 s chat lease prevents common overlap, but an old stalled turn could outlive it. Fence writes by current lease if long turns are supported. Reconcile interrupted replies using persisted cart and history. |

## Security boundaries

- **PASS** at the tested API boundary. The HTTP suite covers missing auth, signup/login, logout, MCP-only scope and cross-user order access. The store uses 24-hour opaque random bearer keys indexed by digest. The local password path uses asynchronous scrypt. Firebase production authentication remains unverified.
- **PARTIAL** for browser protection. Helmet sets CSP. Origin checks reject foreign browser origins on API routes. React renders menu strings as text and the catalogue schema strips descriptions, verified for eight unsafe records. The bearer in sessionStorage remains readable to same-origin script. Retain a narrow CSP and keep third-party scripts out. There is no ambient cookie authentication. Cookie CSRF tokens and a custom JWT verifier are **NOT APPLICABLE** here.
- **PARTIAL** for operational logging. The error handler emits error class names and the agent emits outcome/usage. Keep access tokens, email, prompts, addresses, catalogue text and SDK error bodies out of logs. Use low-cardinality route templates and random request IDs. Check production log access and retention before judging.
- **NOT APPLICABLE** for arbitrary URL fetches, uploads, SQL interpolation and administrative RBAC. The server uses fixed service endpoints, trusted environment configuration and loopback MCP. The batch installer is a build tool. Resource ownership and web/eval/MCP scopes are relevant and tested separately. IAM scope is reviewed in [infrastructure](INFRASTRUCTURE_AUDIT.md).

## Interfaces and boundaries

A retains HTTP, MCP, Firestore, release and IAM ownership on `a/sprint1-backend`. B owns the data CLI, audit reports and offline measurements on `b/sprint1-data`. [#1](https://github.com/yash-rai-93/twiggy-genie/issues/1) coordinates review. No server changes, deployment authorization or Agent A activity are implied by an issue assignment.
