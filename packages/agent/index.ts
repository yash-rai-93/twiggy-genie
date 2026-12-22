import type { Agent } from "../../apps/server/app.ts";
import type {
  Preview,
  Offer,
  Reply,
  Trace,
  Tool,
  Cart,
} from "../contracts/index.ts";
import { CommerceError } from "../catalogue/index.ts";
import { parseRequest, type Constraints } from "./interpret.ts";
import { rank } from "../recommendations/index.ts";
function replaceRequest(s: string) {
  return /less spicy|less hot|kam mirch|milder|^swap/.test(s);
}
type Memory = {
  confirmation?: string;
  filters?: Constraints;
  options?: Record<string, string>;
  topic?: string;
};
const words: Record<Tool, string> = {
  view_cart: "Checked your cart",
  add_to_cart: "Updated your cart",
  get_menu: "Checked menu and ingredients",
  search_restaurants: "Searched open restaurants",
  preview_order: "Verified total and delivery",
  place_order: "Checked your confirmation",
  track_order: "Checked live status",
  cancel_order: "Cancelled the order",
};
export const genie: Agent = async (t) => {
  const s = t.message
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, "");
  const prev = t.previous as Memory;
  const state: Memory = { filters: prev.filters };
  let usage: Reply["usage"];
  const finish = (reply: Reply) => ({
    reply: { ...reply, ...(usage ? { usage } : {}) },
    state,
  });
  const ask = (text: string) => finish({ text, kind: "ask" });
  const refuse = (text: string) => finish({ text, kind: "refuse" });
  const call: typeof t.call = async (name, args) => {
    const output = await t.call(name, args);
    const trace: Trace = { tool: name, summary: words[name] };
    t.emit(trace);
    return output;
  };
  function show(p: Preview, second = false) {
    state.confirmation = p.confirmation_id;
    const text = second
      ? "This is the second check for a purchase above ₹2,000. Confirm this amount again?"
      : p.requires_second_confirmation
        ? "This total exceeds ₹2,000. Two confirmations are required. Continue?"
        : "Here’s your order. Should I place it?";
    return finish({ text, kind: "preview", preview: p });
  }
  async function review(cart: Cart) {
    if (!cart.items.length)
      return ask("Your cart is empty. What would you like to eat?");
    if (state.filters?.budget && cart.total > state.filters.budget)
      return refuse(
        "This exceeds your requested budget. Please adjust the cart or specify a new limit.",
      );
    return show(
      await call("preview_order", { expected_version: cart.version }),
    );
  }
  try {
    if (
      /^(yes|yes please|confirm|place it|go ahead|haan|han|ha[an]+ ji|haan kar do|confirm order)$/.test(
        s,
      )
    ) {
      if (!prev.confirmation)
        return ask(
          "There is no active preview. Would you like to review your cart?",
        );
      const placed = await call("place_order", {
        confirmation_id: prev.confirmation,
      });
      if (placed.second_confirmation)
        return show(placed.second_confirmation, true);
      if (!placed.order)
        throw new CommerceError("Please check your order history.");
      delete state.filters;
      return finish({
        kind: "placed",
        text: "Order placed! I’ll keep you updated here.",
        order: placed.order,
      });
    }
    if (/^(no|nope|nah|nahi|cancel|stop|never mind)$/.test(s))
      return finish({
        kind: "updated",
        text: "Okay, I haven’t placed an order. Your cart is unchanged.",
      });
    if (
      /^(?:track|cancel order|cancel my order|where is|order status|status)/.test(
        s,
      )
    ) {
      const order = t.orders[0];
      if (!order) return refuse("There are no orders to track yet.");
      const next = await call(
        s.startsWith("cancel") ? "cancel_order" : "track_order",
        { order_id: order.order_id },
      );
      return finish({
        kind: "status",
        text:
          "Your latest order is " +
          next.status.toLowerCase().replaceAll("_", " ") +
          ".",
        order: next,
      });
    }
    const cart = await call("view_cart", {});
    const last = cart.items.at(-1);
    if (
      /^(preview|review|checkout|place order|view cart|show (?:my )?cart|order now)/.test(
        s,
      )
    ) {
      state.filters = prev.filters;
      return await review(cart);
    }
    const edit = s.match(
      /^(?:make (?:it|that)|change (?:it )?to|quantity|kar do|isko)\s+(two|three|one|do|teen|\d+)(?: please)?$/,
    );
    const less = /less spicy|less hot|kam mirch|milder/.test(s);
    if (edit || s.startsWith("remove")) {
      if (!last || cart.items.length > 1)
        return ask("Which dish should I change?");
      const qty = edit
        ? ((
            { one: 1, two: 2, three: 3, do: 2, teen: 3 } as Record<
              string,
              number
            >
          )[edit[1]] ?? Number(edit[1]))
        : 0;
      state.filters = prev.filters;
      if (qty * last.price > (prev.filters?.budget ?? t.profile.budget))
        return refuse(
          "That comes to ₹" +
            qty * last.price +
            ", above your requested limit. The cart is unchanged.",
        );
      const next = await call("add_to_cart", {
        dish_id: last.id,
        mode: "set",
        quantity: qty,
        expected_version: cart.version,
      });
      return qty
        ? await review(next)
        : finish({ kind: "updated", text: "I removed that dish." });
    }
    const id = s.match(/^(?:add|order|choose) (d\d{4})$/)?.[1].toUpperCase();
    let selected: Offer | undefined;
    let f: Constraints;
    if (id) {
      if (!prev.options?.[id] || !prev.filters)
        return ask("Which meal would you like me to find again?");
      f = prev.filters;
      const rid = prev.options[id];
      selected = (await call("get_menu", { restaurant_id: rid })).dishes.find(
        (d) => d.id === id && d.eligible,
      );
      if (!selected)
        return refuse("This item is no longer eligible. Please search again.");
    } else {
      const parsed = await parseRequest(s);
      f = parsed.result;
      usage = parsed.usage;
    }
    if (!id && prev.filters) {
      f.excluded = [...new Set([...prev.filters.excluded, ...f.excluded])];
      if (cart.items.length) {
        f.budget = f.budget ?? prev.filters.budget;
        f.diet = f.diet ?? prev.filters.diet;
      }
    }
    if (f.unsupportedAllergy)
      return refuse(
        "I cannot verify all these dietary restrictions from this menu, so I haven’t added anything.",
      );
    const usual = /usual|last meal|order again|reorder/.test(s);
    const repeat = usual
      ? t.orders.find((o) => o.status === "DELIVERED")?.items[0]
      : undefined;
    if (usual && !repeat)
      return ask(
        "I don’t have a delivered order yet. Which cuisine do you prefer?",
      );
    if (repeat) f.query = repeat.name;
    const restaurant = s.match(/\bfrom (?:the )?([a-z ]+ \d+)\b/)?.[1];
    if (less || s.startsWith("swap")) {
      if (!last) return ask("Which dish should I swap?");
      if (less && !last.spice_level)
        return refuse("This dish is already at the minimum spice level.");
      if (cart.items.length > 1) return ask("Which item should I replace?");
      f = {
        ...prev.filters,
        ...f,
        excluded: [
          ...new Set([...(prev.filters?.excluded ?? []), ...f.excluded]),
        ],
        diet: f.diet ?? prev.filters?.diet,
        budget: f.budget ?? prev.filters?.budget,
        quantity: last.quantity,
        query: less ? undefined : s.split(/\bfor\b/)[1]?.trim(),
        eta: f.eta ?? prev.filters?.eta,
      };
    }
    if (
      !id &&
      !replaceRequest(s) &&
      !f.query &&
      !f.cuisine &&
      !f.spice &&
      !f.diet &&
      !f.budget &&
      !f.eta &&
      !restaurant &&
      !f.excluded.length &&
      !/light|dinner|lunch|breakfast|snack|surprise|popular|top rated/.test(s)
    ) {
      state.topic = "food";
      return ask("What sounds good to you — something spicy, light or sweet?");
    }
    state.filters = f;
    const qty = f.quantity ?? 1;
    if (qty < 1 || qty > 100)
      return ask("How many portions would you like, between 1 and 100?");
    const replace = !!last && (less || s.startsWith("swap"));
    const spend = Math.min(t.profile.budget, f.budget ?? Infinity);
    const available =
      spend - cart.total + (replace ? last!.price * last!.quantity : 0);
    const perItem = Math.floor(available / qty);
    const budgetWarning =
      qty > 1 && qty * Number(last?.price ?? 0) > 2000
        ? " Orders above ₹2,000 require two confirmations."
        : "";
    if (perItem < 92) {
      const found = f.query
        ? (
            await call("search_restaurants", {
              query: f.query,
              allergens: f.excluded,
              diet: f.diet,
            })
          ).dishes
        : undefined;
      return refuse(
        (found && !found.length
          ? "That dish is unavailable in " + t.profile.city + ". "
          : "") +
          "There is no meal within ₹" +
          spend +
          " for this quantity." +
          (qty > 1
            ? " Totals over ₹2,000 require an extra confirmation."
            : "") +
          " Would you like to change the dish or quantity?",
      );
    }
    if (!selected) {
      const results = await call("search_restaurants", {
        query: restaurant || f.query,
        cuisine: f.cuisine,
        max_price: perItem,
        allergens: f.excluded,
        diet: f.diet,
        max_eta_minutes: f.eta,
        min_spice: f.spice && f.spice >= 4 ? f.spice : undefined,
        max_spice: less
          ? Math.max(0, last!.spice_level - 1)
          : f.spice !== undefined && f.spice <= 2
            ? 2
            : undefined,
        restaurant_id: last && !replace ? last.restaurant_id : undefined,
        limit: 100,
      });
      const candidates = results.dishes.filter(
        (d) => !replace || d.id !== last?.id,
      );
      const choices =
        process.env.GENIE_RANKING === "baseline"
          ? candidates.sort((a, b) => a.price - b.price || b.rating - a.rating)
          : rank(candidates, perItem, t.orders, f.spice);
      if (!choices.length) {
        const reason = restaurant
          ? "I couldn’t verify that restaurant in " + t.profile.city + "."
          : "I found no matching meal in " +
            t.profile.city +
            " within your budget and dietary restrictions.";
        if (!replace && !usual && !restaurant && (f.query || f.cuisine)) {
          const other = await call("search_restaurants", {
            diet: f.diet,
            allergens: f.excluded,
            max_price: perItem,
            max_eta_minutes: f.eta,
            min_spice: f.spice && f.spice >= 4 ? f.spice : undefined,
            max_spice: f.spice !== undefined && f.spice <= 2 ? 2 : undefined,
            restaurant_id: last?.restaurant_id,
            limit: 100,
          });
          const alternatives = rank(
            other.dishes,
            perItem,
            t.orders,
            f.spice,
          ).slice(0, 2);
          if (alternatives.length) {
            state.options = Object.fromEntries(
              alternatives.map((d) => [d.id, d.restaurant_id]),
            );
            return finish({
              kind: "suggest",
              text:
                reason +
                budgetWarning +
                " Would one of these alternatives work instead? Nothing has been added.",
              offers: alternatives,
            });
          }
        }
        return refuse(
          reason + budgetWarning + " Would you like to try another dish?",
        );
      }
      const top = choices.slice(0, 3);
      state.options = Object.fromEntries(
        top.map((d) => [d.id, d.restaurant_id]),
      );
      if (
        !replace &&
        !usual &&
        /^(show|find|browse|suggest|recommend|explore|what|any|list|ideas)/.test(
          s,
        )
      ) {
        return finish({
          kind: "suggest",
          text:
            "Here are my picks in " +
            t.profile.city +
            ". They fit your profile and requested limits.",
          offers: top,
        });
      }
      selected = top[0];
    }
    if (
      selected.price > perItem ||
      selected.allergens.some((x) => f.excluded.includes(x))
    )
      return refuse("This choice no longer fits the requested limits.");
    const next = await call("add_to_cart", {
      dish_id: selected.id,
      quantity: qty,
      mode: replace ? "replace" : "add",
      replace_dish_id: replace ? last?.id : undefined,
      expected_version: cart.version,
    });
    return await review(next);
  } catch (error) {
    if (error instanceof CommerceError) return refuse(error.message);
    throw error;
  }
};
