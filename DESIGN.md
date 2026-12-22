# Twiggy Genie design

## The illustrated menu

Help diners describe a meal in English or Hinglish, narrow it by price, diet and time, and keep control of checkout. Use the warmth of an Indian lunch counter, the legibility of a printed ticket and the restraint of a banking confirmation. The spoon-carrying steam Genie and a two-row napkin check are the signatures. Reserve the largest illustration for arrival. Keep prices and action verbs prominent in ordering.

## Three coded directions

1. **Food poster.** A large serif invitation faces an original illustrated bowl. Its silhouette, napkin and memorable character make a strong opening on a projector. Accessible real text and two simple actions work on phones. The raster needs compression. Selected for public pages.
2. **Lunch special.** An edge-to-edge photograph opposite a heavy headline makes one meal tangible. Fast to implement but a single cuisine misrepresents the range. Keep photos for optional prompts with text labels.
3. **Order desk.** A utilitarian rail and typewritten itemization make review efficient with a keyboard. Weaker as a first impression, dense on small screens. Retain the working surface, receipt and exact amounts inside the app.

## System

Use Fraunces for public display type and the wordmark, Bricolage for task headings and DM Sans for controls, prices and copy. Local assets only. Set prices in tabular figures. Lead type scales from 40 to 94px, section headings from 32 to 56px, work headings from 18 to 48px, body from 15 to 20px and annotations from 12 to 14px. Use a 4px rhythm, 8–16px within groups and 32–96px between sections. Paper, ink, chilli, leaf and muted ink come from the web CSS variables. Chilli marks the main action, leaf marks successful checks. Use text alongside charts and status colors. Use Lucide strokes except the bowl mark and custom linework. Round action ends, 12–20px forms and panels, subtle borders and shadows only for raised controls. Use native form inputs, details and modal dialogs. Two columns become one at tablet widths. Collapse navigation on narrow phones. Cap the layout for large monitors.

## Navigation and journeys

| Address | Job | Next action |
|---|---|---|
| / | Inspect the service, catalogue size and a guided budget example | Start an order or explore the three decisions |
| /#/how | Select a tiffin tier to explore all eight tools | Read results or open the app |
| /#/results | Compare success, checkouts or latency, inspect missing IDs | Follow the evaluation method or order |
| /#/order | Start a guest session and type, dictate or choose a suggestion | Change a cart, approve or track |
| /#/cart | Review the same cart on a phone | Adjust quantity and request a fresh preview |
| /#/profile | Edit delivery, budget, diet and allergens | Save, then start a new request |
| /#/orders | Check recent orders and their current status | Find a delivered meal again |
| /#/account | Sign up, sign in or end the session | Return to the account’s cart |
| /#/mcp | Issue a personal assistant token | Copy privately to a compatible client |

Hash navigation preserves direct links on the existing static server, including refresh and browser history. Sheets share the ordering workspace and preserve drafts when moving between them. Returning to the public site ends the current view. Reopening the app reads authoritative cart and order state, without restoring chat or an unseen confirmation. A guest can order without registering. No admin screen, fictitious testimonials or live model dashboard.

The source of truth for implementation is the React application. See [motion](MOTION_GUIDELINES.md), [API dependencies](FRONTEND_BACKEND_CONTRACTS.md), [verification](FRONTEND_REPORT.md) and [font license](apps/web/public/Fraunces-LICENSE.txt). The custom steam Genie is generated artwork. Food photos are illustrative and retained from the existing app, with attribution under apps/web/public/food.
