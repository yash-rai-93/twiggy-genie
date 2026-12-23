# Twiggy Genie rehearsal

## Show a missing dish · 75 seconds

Use a fresh Delhi guest with any diet and a ₹500 budget. Ask for “chicken biryani for two”. Point out why each real option is related. Check two portions and the full price. Say “Dusra wala dikhao” to inspect the second card, then “Haan pehla wala” to choose the single displayed option. Verify the preview, explicitly approve once, track the sandbox order and cancel promptly. If no second option is available, choose a visible eligible card.

Switch to the public replay and filter missed cases by dessert. Expand the Mumbai counts and show why no savoury substitution is offered. Close on **36/40 strict**, the four missing listings and **four additional accepted journeys**. Identify the local rules run and historical Gemini run separately. Avoid implying the current GPT service ran those batches.

Use a new private window with no saved account. All orders, delivery statuses and prices are simulated. Never show an email, a token, the developer console or a real delivery address. Start on the illustrated home page. Choose Start an order to open the guest workspace at `/#/order`. For a no-account introduction, open How it works and lift the approval tier. Evaluation shows historical measurements. Rehearse the deployed build before presenting.

## Opening · 30 seconds

> A dinner suggestion is only useful if it fits the person's budget, dietary limits and time. Here a guest can ask in Hinglish, check what the menu actually offers and change their mind without accidentally placing an order. I’ll try a request, make it too expensive, then show what happens when I say yes to the old price.

## Three-minute route

| Time | Action | Evidence to point out |
|---|---|---|
| 0:30 | In Bengaluru, send “₹300 ke andar kuch spicy veg mangwa do, peanuts nahi chahiye aur 30 minute mein mil jaana chahiye”. | Read the live price, estimated time, spice and listed allergens. In the local rules rehearsal the preview is ₹272. Never promise an allergen-free kitchen. |
| 0:55 | Send “make it two”, then “yes”. | The second portion exceeds the cap. The cart stays unchanged and the earlier approval is unusable. Open Orders if needed to verify it is empty. |
| 1:15 | Send “Review cart”. Read the preview before selecting “Yes, place order”. | One simulated order. Watch the status change to accepted, then cancel promptly before preparation begins at 25 seconds. |
| 1:45 | Use a separate private context. In Preferences set Pune and ₹4,000, save and reload. Ask “order 10 kadai paneer”. | The saved city persists in that session. The first approval for a total over ₹2,000 leads to a second review. Only a separate approval can place it. |
| 2:30 | Show the [evaluation](EVALUATION.md) and one failure. | An unavailable request still costs a point. The updated hosted build scored 36/40. One case used rules fallback. All four catalogue gaps remain strict misses. |

The tool trace shows a user-facing summary of the calls. It does not expose model reasoning. Use the [longer walkthrough](WALKTHROUGH.md) if asked about the eight MCP tools, storage or consent. Dictation was exercised with a stub only. Leave microphone and speech output out of a live judging claim unless tested on the actual device.

## Hosted rehearsal · 22 December 2026

Fresh 390×844 Chromium guest contexts with reduced motion exercised the deployed ordering flow at e4ad9ec. The public guide and recorded latency view opened without a guest session. The Hinglish request showed a ₹272, 19-minute preview. The ₹544 edit and stale yes placed nothing. Fresh review and explicit consent created one simulated order, which reached Accepted and was cancelled. The Orders dialog and history API showed the cancellation. The second guest had empty history and retained the Pune and budget preferences after reload. The ₹2,280 preview placed zero orders after the first approval. A second approval placed one, which was cancelled.

This was a hosted sandbox browser check. The entrant rehearsal, physical phones and screen readers remain open. The evaluation shows recorded results. Use the [updated hosted report](EVALUATION.md#hosted-retest-on-the-updated-release--22-december-2026) for the measured retest and the fallback caveat.

## Failure and fallback

- A lost response can hide a committed purchase. Open Orders and check the cart before sending anything else. The [response-loss test](tests/e2e/release.spec.ts) lets the server finish a real sandbox placement and discards the browser response. It checks that the app refreshes state, shows one order and sends no second request.
- If the hosted service or model is unavailable, announce the switch to a local rules demonstration. Prepare the build and verified data **before** the presentation. Launch a separate process with no provider, Redis or emulator configuration.

```bash
npm ci
npm run data
npm run build
env -u REDIS_HOST -u FIRESTORE_EMULATOR_HOST -u FIREBASE_AUTH_EMULATOR_HOST \
  -u K_SERVICE NODE_ENV=development GENIE_MODEL=rules STORE=memory PORT=3132 npm start
```

Use a fresh browser context on the local service. The local store disappears on restart. Do not compare order IDs between the hosted and fallback sessions.

## Backup recording checklist

1. Check the final commit, guest entry, catalogue version, network, timer and audio. Disable personal notifications and close unrelated tabs.
2. Record a clean run of the budget trap and both confirmations. Keep the visible price and consent controls on screen. Label the exact environment and extraction mode.
3. Review playback at mobile and presentation sizes. Check any captions, blur incidental identifiers and remove secrets. Keep the synthetic screenshots below available offline. Do not present a recording as a live run.
4. Recheck the final public URL and deployment with A. The entrant controls publication and submission.

[Desktop start](benchmarks/browser/1366-home.png) · [Tablet preview](benchmarks/browser/820-preview.png) · [Phone start](benchmarks/browser/390-home.png) · [Narrow checkout](benchmarks/browser/320-preview.png)
