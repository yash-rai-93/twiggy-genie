# Three-minute sandbox walkthrough

For the [recovery demonstration](DEMO.md), start with an empty Delhi cart. Compare suggestions, inspect a card and show that only an explicit choice produces the preview. Then open [Evaluation replay](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/replay), choose **Missed**, type **dessert** and expand **Why this result?** to show the city count before restrictions. Download the offline JSON for the full record.

Open the [home page](https://twiggy-genie-ibh4g3ejba-el.a.run.app/) in a private window. For a quick introduction, choose **See how it works**, then open **How it works** and select **Approval**. The guide illustrates a transaction without creating an account. Choose **Start an order** to open the guest workspace.

For repeatable prompts, rehearse with the [local rules setup and backup plan](DEMO.md). The hosted model may suggest a dish before adding it. Check the cart and preview before narrating a purchase. The restaurant data, prices and delivery statuses are simulated. Keep the account menu and personal credentials out of the recording.

1. **Ask in Hinglish.** With Bengaluru selected, send “₹300 ke andar kuch spicy veg mangwa do, peanuts nahi chahiye aur 30 minute mein mil jaana chahiye”. Show the search and cart tool activity. Check the preview total, spice, allergens, address and ETA.
2. **Change the quantity.** Type “make it two”. The requested limit prevents the change. Type “yes” and verify that the old preview cannot place an order. Send “Review cart” to get a new preview.
3. **Confirm and track.** Select “Yes, place order”. Show the order ID and status. Open **Orders** to see recent orders, then close it. Cancel before preparation starts at 25 seconds. For a delivery demo, leave a separate order running for 90 seconds.

### Optional checks for the longer walkthrough

1. **Check consent across views.** In a fresh session send “Order a dosa under 400”. Choose “New view”, then type “yes”. Check that Orders is empty.
2. **Show the extra confirmation.** Set Pune and a ₹4,000 default budget in Preferences. Send “order 10 kadai paneer”. Select “Yes, continue”. A second review appears before “Yes, place order” can create the order.
3. **Show interoperability.** Run the [Inspector example](README.md#connect-an-mcp-assistant) off camera and show the eight tool names. Explain how a separate assistant uses the same commerce checks.

The public charts show the earlier comparison. Use the [latest hosted results](README.md#evaluation-results) for the retest. Open [Evaluation](https://twiggy-genie-ibh4g3ejba-el.a.run.app/#/results) and select **Chat p95** to show latency. Explain the [measured results](EVALUATION.md), including unavailable requests. These are recorded measurements. Before recording the release, rerun the steps against the integrated build and check that the mobile cart cannot cover the confirmation action.

## Twenty-minute code walkthrough

| Time | What to demonstrate | Code to open |
|---|---|---|
| 0–3 minutes | Show the guest ordering flow above. Inspect the trace and the price before confirming. | [Routes](apps/web/main.tsx), [guide](apps/web/Guide.tsx), [order workspace](apps/web/Workspace.tsx) |
| 3–6 minutes | Follow a request from the bearer check through the HTTP client and typed MCP tools. Explain how the server chooses the user ID. | [HTTP routes](apps/server/app.ts), [MCP](packages/mcp-server/index.ts), [contracts](packages/contracts/index.ts) |
| 6–10 minutes | Show how the controller decides whether to ask, offer or edit. Repeat the wrong-target swap and a late allergy. Explain when extraction falls back to rules. Compare 28/40 on the earlier hosted run with 36/40 on the retest. Explain why one successful fallback still failed the expected-model check. | [Controller](packages/agent/index.ts), [extraction](packages/agent/interpret.ts), [examples](tests/integration/conversation.test.ts) |
| 10–14 minutes | Trace a preview through version, expiry, full line comparison and the transaction. Explain how two simultaneous confirmations can create only one order. | [Commerce](packages/commerce/index.ts), [storage](apps/server/store.ts), [HTTP tests](tests/integration/http.test.ts) |
| 14–17 minutes | Explain one failure, reproduce it and inspect the assertion that prevents recurrence. Compare a price-first search with an ETA-first search. | [Search regressions](tests/integration/search.test.ts), [ranking](packages/recommendations/index.ts) |
| 17–20 minutes | Explain strict misses, measured safety, hosted checks still required and the cost and delivery-time trade-off. | [Audit](packages/evals/audit.ts), [results](EVALUATION.md), [operations](infra/README.md) |

### Three questions to rehearse

**Why enforce confirmation in commerce?** External clients can bypass the web UI. All clients have to present a valid user-scoped preview ID to the server. After a cart change, timeout or successful use, the old ID cannot place an order. Above ₹2,000 the first confirmation exchanges the ID for a new challenge. An external assistant remains responsible for obtaining actual human consent.

**When should Genie ask?** An ambiguous edit can change the wrong item. With a dosa in the cart, asking to swap a biryani for a milder dish should prompt a clarification. A matching target can be changed, but the result still needs a fresh preview. A failed edit containing a new allergy must also preserve that restriction.

**What changed after a failure?** A search for a low-priced dosa could return sweets because the venue was named Dosa Junction. The regression was outside the 40 supplied requests. Search now separates dish and venue matching and applies the requested sort before truncating. For a genuinely unavailable meal, report the strict miss even when the response offers a safe substitute.
