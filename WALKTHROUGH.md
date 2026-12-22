# Three-minute sandbox walkthrough

Use a fresh guest session with rule parsing. The restaurant data, prices and delivery statuses are simulated. Keep the account menu and personal credentials out of the recording.

1. **Ask in Hinglish.** With Bengaluru selected, send “₹300 ke andar kuch spicy veg mangwa do, peanuts nahi chahiye aur 30 minute mein mil jaana chahiye”. Show the search and cart tool activity. Check the preview total, spice, allergens, address and ETA.
2. **Change the quantity.** Type “make it two”. The requested limit prevents the change. Type “yes” and verify that the old preview cannot place an order. Send “Review cart” to get a new preview.
3. **Confirm and track.** Select “Yes, place order”. Show the order ID and status. Cancel before preparation starts at 25 seconds. For a delivery demo, leave a separate order running for 90 seconds.
4. **Check consent across views.** In a fresh session send “Order a dosa under 400”. Choose “New view”, then type “yes”. Check that Orders is empty.
5. **Show the extra confirmation.** Set Pune and a ₹4,000 default budget in Preferences. Send “order 10 kadai paneer”. Select “Yes, continue”. A second review appears before “Yes, place order” can create the order.
6. **Show interoperability.** Run the [Inspector example](README.md#connect-an-mcp-assistant) off camera and show the eight tool names. Explain how a separate assistant uses the same commerce checks.

Close with the [measured results](EVALUATION.md), including unavailable requests. Before recording the release, rerun the steps against the integrated build and check that the mobile cart cannot cover the confirmation action.
