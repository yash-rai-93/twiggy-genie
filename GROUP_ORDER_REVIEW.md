# Reviewing the shared table

Enable only in local development with the group backend from #69. Use three separate browser contexts. The host and friends need the same city. Each diner’s saved profile is checked independently and the host’s food constraints apply to the whole cart.

1. In Bengaluru, pick a dish and open **Order together**. Choose a display name, a budget within the saved limit and the quantities to copy. The personal cart stays separate.
2. Choose **Invite friend**. Send the invitation privately. Each link works once for up to 15 minutes. Making a new one replaces the previous link. The app removes the fragment before displaying the join form. Reloading before joining requires opening the link again.
3. In a second browser choose a name and review private preferences. Joining shows only group data. The browser keeps the active table ID for this session. Add a dish and mark ready. A third browser using the same invitation should be refused.
4. Review each subtotal. The host waits for every guest to mark ready. Locking freezes edits. Reopening clears readiness and previous approvals. A fresh private preview shows the delivery address, items, listed allergens, ETA and amount. Only the host can approve. Above ₹2,000 a second distinct approval is required.
5. Check that everyone sees the simulated order status and that only the host sees the purchase in personal history. The group route uses dedicated edits. Personal chat and the microphone are unavailable inside the group.

The UI shows confirmed snapshots. Members on other devices can take about five seconds to see changes. If an edit conflicts, read the refreshed table before trying again. The browser does not repeat a write when a response is lost. A session has one active table shortcut. Membership and access are enforced by the server. Tables expire after two hours.

For release, leave production off until the owner clears the switch and storage prerequisites in API_SPEC.md. Tests exercise three separate Chromium contexts using the memory server. They do not establish performance on physical phones or a deployed Firestore instance.
