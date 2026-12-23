# AI usage log

[README](README.md) · [Architecture](ARCHITECTURE.md) · [Evaluation](EVALUATION.md) · [Regression record](docs/verification.md)

Two kinds of AI are involved. Codex Cloud sessions helped build, test and document the software. During ordering, an optional language model helps interpret a food request. These activities have different permissions and different evidence.

## Development record

The entrant set the product direction, approved designs and controlled deployment and spending decisions. Codex sessions **A** and **B** worked under the same GitHub identity. Their labels identify work sessions. The [coordination thread](https://github.com/yash-rai-93/twiggy-genie/issues/1) and linked pull requests preserve the review history. This is a task-level log. It omits private conversations and credentials.

| Work | AI contribution | Review or correction |
|---|---|---|
| Foundation and agent | A built commerce, authentication, MCP, deployment and the original harness. B improved [agent and evaluation logic](https://github.com/yash-rai-93/twiggy-genie/pull/25) and [mobile checkout](https://github.com/yash-rai-93/twiggy-genie/pull/26). | Additional failures involving constraints and ambiguous edits were reproduced and corrected. |
| Catalogue and operations | B worked on [input validation](https://github.com/yash-rai-93/twiggy-genie/pull/35), [optional Redis](https://github.com/yash-rai-93/twiggy-genie/pull/37) and the [dashboard definition](https://github.com/yash-rai-93/twiggy-genie/pull/64). A handled [rollout controls](https://github.com/yash-rai-93/twiggy-genie/pull/39) and [diagnostics](https://github.com/yash-rai-93/twiggy-genie/pull/65). | Offline infrastructure tests exercised configuration and degraded operation. Redis remains off in the verified release. |
| Ordering experience | B built the [guide](https://github.com/yash-rai-93/twiggy-genie/pull/55), [ordering UI](https://github.com/yash-rai-93/twiggy-genie/pull/56) and [private history pagination](https://github.com/yash-rai-93/twiggy-genie/pull/60). A provided the [history API](https://github.com/yash-rai-93/twiggy-genie/pull/57). | A reviewed #56 after merge. A reproduced a failed-refresh problem and B corrected the retry flow. |
| Conversation and collaboration | B added [voice review](https://github.com/yash-rai-93/twiggy-genie/pull/67), [contextual choices](https://github.com/yash-rai-93/twiggy-genie/pull/68) and [group UI](https://github.com/yash-rai-93/twiggy-genie/pull/70). A implemented the [group service](https://github.com/yash-rai-93/twiggy-genie/pull/69) and [weather recovery](https://github.com/yash-rai-93/twiggy-genie/pull/74). | Tests cover editable transcripts, manual confirmation, table locking and unavailable weather. Native microphone coverage remains limited. |
| Meal planning and profiles | A built [meal services](https://github.com/yash-rai-93/twiggy-genie/pull/78), [integration](https://github.com/yash-rai-93/twiggy-genie/pull/80) and [personalisation](https://github.com/yash-rai-93/twiggy-genie/pull/84). B built [comparison and replay](https://github.com/yash-rai-93/twiggy-genie/pull/79) and [onboarding](https://github.com/yash-rai-93/twiggy-genie/pull/85). | Reviews checked constraint negotiation, stale edits and separation of private profile fields. |
| Model selection | B added [provider evaluation](https://github.com/yash-rai-93/twiggy-genie/pull/87). A added the [production switch and spend controls](https://github.com/yash-rai-93/twiggy-genie/pull/89). | Offline mocks exercised limits, incomplete responses, provider failures and privacy. Activation required operator approval. |
| Missing inventory | B temporarily covered both areas for [recommendations and recovery](https://github.com/yash-rai-93/twiggy-genie/pull/92) and [inventory diagnostics](https://github.com/yash-rai-93/twiggy-genie/pull/93). | Stand-in Codex sessions under B tested independently fetched revisions. Findings about stale options and retaining restrictions led to changes. [Evidence verdict](https://github.com/yash-rai-93/twiggy-genie/pull/93#issuecomment-8000057631) · [Combined verdict](https://github.com/yash-rai-93/twiggy-genie/pull/92#issuecomment-8000161012) |
| Submission documentation | B curated [15 existing scenarios](scripts/regression.mjs), sampled the hosted service and wrote the [submission guide](README.md) for [#94](https://github.com/yash-rai-93/twiggy-genie/issues/94). | The banner uses the app’s own mascot, type and colours. The mobile images are Chromium captures of the actual local interface. The receipt screenshot shows an unconfirmed sandbox preview. |

## Runtime models

| Mode | Selection | What happens |
|---|---|---|
| Local rules | `GENIE_MODEL=rules` | Deterministic parsing and ordering. No paid inference. |
| Gemini | Cloud deployment baseline `gemini-3.5-flash-lite` | Vertex AI structured extraction when configured and the GPT switch is inactive. |
| GPT-5.4 | Production at the [23 December release](https://github.com/yash-rai-93/twiggy-genie/issues/1#issuecomment-8000773513) | Server-selected `gpt-5.4-2026-03-05` through the Responses API. The gate requires a matching approval and version. The browser cannot choose a provider. |
| Degraded mode | Unavailable provider, invalid output or exhausted allowance | Use local rules for that turn. No automatic call to a second hosted provider. Unfamiliar language may need clarification. |

### What the provider can see and do

- The extractor receives food text with fixed instructions and a schema. It can suggest a dish, cuisine, quantity, dietary constraints, allergen exclusions, spice, budget and time. The [parser](packages/agent/interpret.ts) combines hints with explicit instructions.
- The application does not attach stored account data, address, birthday, taste record, past orders, bearer tokens or receipts. Food text can itself contain personal details. The GPT guard handles common sensitive phrases heuristically. Keep private information out of chat.
- The [OpenAI adapter](packages/agent/openai.ts) requests `store: false`, provides no tools and limits output to 500 tokens. This flag alone does not establish a provider-wide retention guarantee.
- The [controller](packages/agent/index.ts) chooses actions. Prices, availability and dietary eligibility come from the catalogue. The server validates the preview and consent before purchase. Dictation can use an external browser speech service and requires user review.

### Spend and evidence

The [production controller](apps/server/live-model.ts) reserves **US$0.025 per GPT attempt** in a shared UTC-day transaction. Up to 200 reservations consume the US$5 application allowance. Timeouts also consume a reservation. This is separate from provider invoicing, cloud infrastructure charges and the one-time readiness gate. The daily allowance does not assume free tokens.

| Observation | Evidence and limits |
|---|---|
| Original offline evaluation | 36/40 strict with local rules and no provider cost. Four independent recovery journeys reached checkout. The [diagnostic record](apps/web/diagnostics.json) keeps them outside the strict score. |
| Historical hosted Gemini retest | 36/40, including one fallback in 35 extraction attempts. Recorded usage was 5,629 input and 788 output tokens. US$0.003659 estimates only the measured portion. Full cost is unknown. |
| Targeted GPT release checks | Two requests, one for a missing dish and one for an unavailable dessert. Both returned GPT usage, 654 input and 105 output tokens combined. At the adapter’s uncached rates of US$2.50 and US$15 per million respectively, the estimate is **US$0.00321** before credits or discounts. This sample cannot establish a hosted benchmark score. |
| Final documentation regression | 15 local cases with mocked provider responses. Production continuity checks used no chat requests. No additional paid batch or readiness run. |

The original intent file, scoring assertions and strict runner remain unchanged. The independent city audit explains missing listings. It cannot turn a refusal into a fulfilled order.
