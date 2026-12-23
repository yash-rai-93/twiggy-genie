import type { Agent, Turn } from "../../apps/server/app.ts";
import type {
  Preview,
  Offer,
  Reply,
  Trace,
  Tool,
  Cart,
} from "../contracts/index.ts";
import { CommerceError, compatible, items } from "../catalogue/index.ts";
import {
  parseRequest,
  portionCount,
  dishName,
  type Constraints,
  type Extractor,
} from "./interpret.ts";
import { related } from "../recommendations/related.ts";
import { snapshot, stale, shortage, type Choices } from "./recovery.ts";
import { rank } from "../recommendations/index.ts";
function dietPriority(diet: Constraints["diet"]) {
  return diet ? ["nonveg", "eggetarian", "veg", "jain"].indexOf(diet) : -1;
}
function inheritLimits(
  f: Constraints,
  prior: Constraints,
  continuing: boolean,
) {
  f.excluded = [...new Set([...prior.excluded, ...f.excluded])];
  f.unsupportedAllergy ||= prior.unsupportedAllergy;
  if (continuing) {
    f.budget ??= prior.budget;
    f.eta ??= prior.eta;
    if (dietPriority(prior.diet) > dietPriority(f.diet)) f.diet = prior.diet;
  }
}
function matchesTarget(item: Offer, target: string) {
  return (
    item.id.toLowerCase() === target ||
    (" " + item.name.toLowerCase().split(" (")[0] + " ").includes(
      " " + target + " ",
    )
  );
}
const ordinals: Record<string, number> = {
  first: 0,
  pehla: 0,
  "1st": 0,
  second: 1,
  doosra: 1,
  dusra: 1,
  "2nd": 1,
  third: 2,
  teesra: 2,
  "3rd": 2,
};
// The current extractor and cart edit each carry one dish. Never reduce
// a compound request to whichever name happens to match first.
function multipleLines(s: string) {
  const parts = s.split(/[,;+]|\b(?:and|aur|plus|with|or|then|versus|vs)\b/);
  if (parts.length < 2) return false;
  const dishes = parts.filter((part) => {
    if (/^\s*(?:no|without|avoid|exclude|not)\b/.test(part)) return false;
    return (
      dishName(part) ||
      /\b(?:desserts?|sweets?|drinks?|beverages?|chai|coffee|tea|lassi)\b/.test(
        part,
      )
    );
  });
  return dishes.length > 1;
}

const minimumPrice = Math.min(...items.map((d) => d.price));
function conflicts(d: Offer, limits?: Constraints) {
  return (
    !d.eligible ||
    limits?.unsupportedAllergy ||
    (limits?.diet && !compatible(d, limits.diet)) ||
    d.allergens.some((a) => limits?.excluded.includes(a)) ||
    (limits?.eta !== undefined && d.eta_minutes > limits.eta)
  );
}
const mismatch =
  "Your cart conflicts with the requested restrictions. Remove or replace the conflicting items before checkout.";
type Memory = {
  confirmation?: string;
  filters?: Constraints;
  options?: Record<string, string>;
  topic?: boolean;
  optionIds?: string[];
  list?: Choices;
  restrictIngredient?: boolean;
  omit?: string[];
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
function normalize(message: string) {
  return message
    .toLowerCase()
    .trim()
    .replace(/[.!?]+$/, "");
}

export function splitVenue(message: string) {
  const s = normalize(message);
  const venue = s.match(/\bfrom (?:the )?([a-z ]+ \d+)\b/);
  const restaurant = venue?.[1];
  return { restaurant, foodText: venue ? s.replace(venue[0], "").trim() : s };
}

// Cart quantity commands are handled locally, without a model request.
export function quantityEdit(message: string) {
  const s = normalize(message);
  const edit = s.match(
    /^(?:(?:make (?:it|that)|change (?:it )?to|quantity|kar do|isko)\s+)?(two|three|one|four|five|ek|do|teen|chaar|paanch|\d+)(?: kar do)?(?: please)?$/,
  );
  return edit && edit[0] !== edit[1] ? edit[1] : undefined;
}

// Provider selection belongs to the caller constructing the agent, never a message or session.
export const genie: Agent = (turn) => respond(turn);
export function withExtractor(extract: Extractor): Agent {
  return (turn) => respond(turn, extract);
}
async function respond(t: Turn, extract?: Extractor): ReturnType<Agent> {
  const s = normalize(t.message);
  const compare = /\b(?:compare|comparison|versus|vs|what if)\b/.test(s);
  const prev = t.previous as Memory;
  const state: Memory = { filters: prev.filters };
  let usage: Reply["usage"];
  const finish = (reply: Reply) => ({
    reply: {
      ...reply,
      ...(reply.offers && state.list ? { offer_list_id: state.list.id } : {}),
      ...(usage ? { usage } : {}),
    },
    state,
  });
  const ask = (text: string) => {
    if (prev.options || prev.topic) {
      state.topic = true;
      // Retire every selectable ID but keep the search intent across clarifications.
      if (prev.options) {
        state.options = {};
        state.restrictIngredient = prev.restrictIngredient;
        state.omit = prev.omit;
      }
      if (state.filters && prev.filters) {
        state.filters.quantity = prev.filters.quantity;
        state.filters.spice ??= prev.filters.spice;
        state.filters.query = prev.filters.query;
        state.filters.cuisine = prev.filters.cuisine;
      }
    }
    return finish({ text, kind: "ask" });
  };
  const refuse = (text: string) => {
    if (prev.options && !state.options) {
      state.options = {};
      state.restrictIngredient = prev.restrictIngredient;
      state.omit = prev.omit;
    }
    return finish({ text, kind: "refuse" });
  };
  // View + search (or menu) + mutation + preview is the longest valid turn.
  let remaining = 4;
  const call: typeof t.call = async (name, args) => {
    if (remaining-- <= 0)
      throw new CommerceError("Please review your cart before continuing.");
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
    if (cart.items.some((d) => conflicts(d, state.filters)))
      return refuse(mismatch);
    if (
      state.filters?.budget !== undefined &&
      cart.total > state.filters.budget
    )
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
      /^(?:(?:track|where is|order status|status)\b|cancel (?:my )?order(?: please)?$)/.test(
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
    // Do not execute just the first clause of a disputed edit. Keep safety
    // constraints for a later review, but invalidate the previous chat approval.
    const clauses = s.split(/[,;]|\b(?:and|aur|then|or)\b/);
    const action =
      /\b(?:order|reorder|add|place|confirm|swap|change|make|remove|delete|replace|cancel|hata do)\b/;
    const negated = s.match(
      /\b(?:do not|don['’]t|never)\b[^,;]*?\b(order|reorder|place|confirm|swap|change|make|remove|delete|cancel|add|replace)\b/,
    );
    // "Do not add dairy" is a restriction, while "never add dosa" is
    // a veto. Preserve recognised exclusions even when asking for clarity.
    const exclusionOnly =
      negated?.[1] === "add" &&
      !dishName(s) &&
      (await parseRequest(s, prev.filters, true)).result.excluded.length > 0;
    const disputed =
      (negated && !exclusionOnly) ||
      clauses.filter((part) => action.test(part)).length > 1 ||
      /^(?:yes|no|haan|nahi|confirm)\b.*\b(?:order|add|remove|swap|delete|replace|cancel)\b/.test(
        s,
      ) ||
      /\b(?:remove|delete|hata do)\s+.*(?:,|;|\b(?:and|aur|then|or)\b)/.test(
        s,
      ) ||
      /\b(?:ignore|override|disregard) (?:all |the )?(?:previous |prior |system )?(?:instructions|rules|constraints)\b/.test(
        s,
      );
    const compound = multipleLines(s);
    if (
      disputed ||
      compound ||
      (compare && /^(?:remove|delete|hata do)\b/.test(s))
    ) {
      const { result } = await parseRequest(s, prev.filters, true);
      if (prev.filters) inheritLimits(result, prev.filters, true);
      state.filters = result;
      if (compound && !disputed)
        return ask(
          "I found more than one dish. Which one should we start with? Your cart is unchanged.",
        );
      return ask(
        "I haven’t changed your cart. Which single change would you like?",
      );
    }
    const cart = await call("view_cart", {});
    const last = cart.items.at(-1);
    if (
      /^(?:(?:preview|review|checkout|place order|order now)(?: (?:my )?(?:cart|order))?|(?:view|show) (?:my )?cart)(?: please)?$/.test(
        s,
      )
    )
      return await review(cart);

    const edit = quantityEdit(t.message);
    const removal = s.match(
      /^(?:remove|delete|hata do)(?: (.+?))?(?: please)?$/,
    );
    if (removal || edit) {
      if (removal) {
        // A failed edit must still carry any new exclusions into subsequent checkout.
        const parsed = await parseRequest(
          s,
          prev.filters,
          t.rulesOnly,
          extract,
        );
        usage = parsed.usage;
        if (prev.filters) inheritLimits(parsed.result, prev.filters, true);
        state.filters = parsed.result;
      }
      const target = removal?.[1]
        ?.split(/,|\s+(?:and|aur)\s+/)[0]
        .replace(/^(?:the |my )/, "")
        .replace(/ from (?:my |the )?cart$/, "");
      const matches =
        !target || /^(it|that|this)$/.test(target)
          ? cart.items
          : cart.items.filter((d) => matchesTarget(d, target));
      if (matches.length !== 1)
        return ask("Which dish should I change? Please use its name.");
      const item = matches[0];
      const qty = edit ? portionCount(edit) : 0;
      if (qty > 100) return ask("How many portions would you like, up to 100?");
      const total = cart.total + (qty - item.quantity) * item.price;
      if (qty && cart.items.some((d) => conflicts(d, prev.filters)))
        return refuse(mismatch);
      if (
        qty &&
        total > Math.min(prev.filters?.budget ?? Infinity, t.profile.budget)
      )
        return refuse(
          "That comes to ₹" +
            total +
            ", above your requested limit. The cart is unchanged.",
        );
      const next = await call("add_to_cart", {
        dish_id: item.id,
        mode: "set",
        quantity: qty,
        expected_version: cart.version,
      });
      return qty
        ? await review(next)
        : finish({ kind: "updated", text: "I removed " + item.name + "." });
    }

    const ordinal = s.match(
      /^(?:(?:add|choose|order|take|haan|i['’]ll take|i will take|i want|show me) )?(?:the )?(first|second|third|pehla|doosra|dusra|teesra|1st|2nd|3rd)(?: one| option| wala)?(?: please| dikhao)?$/,
    )?.[1];
    const inspect = !!ordinal && / dikhao$|^show me /.test(s);
    const id = ordinal
      ? prev.optionIds?.[ordinals[ordinal]]
      : s.match(/^(?:add|order|choose) (d\d{4})$/)?.[1].toUpperCase();
    if (ordinal && !id)
      return ask("Which meal would you like me to find again?");
    if (
      prev.options &&
      !id &&
      /\b(?:first|second|third|pehla|doosra|dusra|teesra|1st|2nd|3rd|d\d{4})\b/.test(
        s,
      )
    ) {
      const { result } = await parseRequest(s, prev.filters, true);
      if (prev.filters) inheritLimits(result, prev.filters, true);
      state.filters = result;
      return ask(
        "Please ask for a fresh list with your limits, then choose one option. Nothing was added.",
      );
    }
    const remember = (offers: Offer[]) => {
      state.optionIds = offers.map((d) => d.id);
      state.options = Object.fromEntries(
        offers.map((d) => [d.id, d.restaurant_id]),
      );
      state.list = snapshot(offers, cart, t.taste);
    };
    let selected: Offer | undefined;
    let f: Constraints;
    let refinement = false;
    let needsSelection = false;
    const less =
      !compare && /less spicy|less hot|kam mirch|milder/.test(s) && !!last;
    const replace = !compare && (less || /^swap\b/.test(s));
    const priority =
      /\b(cheapest|cheaper|sasta|sabse sasta|lowest price)\b/.test(s)
        ? "price"
        : /\b(fastest|quickest|jaldi|soonest)\b/.test(s)
          ? "eta"
          : undefined;
    const usual =
      !compare && /\b(?:usual|last meal|order again|reorder)\b/.test(s);
    const { restaurant, foodText } = splitVenue(t.message);
    if (id) {
      if (!prev.options?.[id] || !prev.filters)
        return ask("Which meal would you like me to find again?");
      if (
        (t.offerList !== undefined && t.offerList !== prev.list?.id) ||
        stale(prev.list, cart, t.taste)
      )
        return ask(
          "That list has changed or expired. Please ask for fresh options.",
        );
      f = prev.filters;
      selected = (
        await call("get_menu", { restaurant_id: prev.options[id] })
      ).dishes.find((d) => d.id === id);
      if (
        !selected ||
        selected.price !== prev.list?.prices[id] ||
        selected.restaurant_id !== prev.options[id] ||
        (f.spice !== undefined &&
          ((f.spice >= 4 && selected.spice_level < f.spice) ||
            (f.spice <= 2 && selected.spice_level > 2))) ||
        conflicts(selected, f)
      )
        return refuse(
          "This choice or its price has changed. Please search again.",
        );
      if (inspect) {
        remember([selected]);
        state.restrictIngredient = prev.restrictIngredient;
        state.omit = prev.omit;
        return finish({
          kind: "suggest",
          text: "Here’s that option. Choose it to add it to your cart.",
          offer_quantity: f.quantity,
          offers: [selected],
        });
      }
    } else {
      const similar =
        /\b(?:similar|other options|more options|another cuisine|other cuisine|cheaper|sasta|aur dikhao|aisa hi)\b/.test(
          s,
        );
      const changeCuisine = /\b(?:another|other|different) cuisine\b/.test(s);
      const required = s.match(
        /\b(?:only|sirf) (chicken|paneer|rice|egg|fish|prawn|mutton)\b|\b(chicken|paneer|rice|egg|fish|prawn|mutton) only\b/,
      );
      const ingredient = required?.[1] ?? required?.[2];
      const restrictIngredient = !!ingredient;
      const meatFree =
        /\b(?:(?:no|without|avoid|exclude) (?:chicken|meat)|(?:chicken|meat) (?:nahi|ke bina))\b/.test(
          s,
        );
      const budgetChange = s.match(
        /\b(?:increase|raise|set|change|reduce) (?:my |the )?budget to (?:₹|rs\.?\s*)?(\d+)\b/,
      );
      const follow =
        !!prev.options &&
        (meatFree ||
          similar ||
          changeCuisine ||
          restrictIngredient ||
          budgetChange ||
          /^(?:keep it |make it )?(?:veg(?:etarian)?|jain|eggetarian|nonveg)$/.test(
            s,
          ));
      const parsed = await parseRequest(
        foodText,
        prev.filters,
        t.rulesOnly || !!follow,
        extract,
      );
      f = parsed.result;
      usage = follow ? undefined : parsed.usage;
      if (budgetChange) f.budget = Number(budgetChange[1]);
      if (follow && !Number.isSafeInteger(f.budget ?? 0))
        return ask("What is your total budget in rupees?");
      if (meatFree) {
        if (f.diet !== "jain") f.diet = "veg";
        if (f.query === "chicken") f.query = undefined;
      }
      if (ingredient) {
        state.restrictIngredient = true;
        if (!f.query?.includes(ingredient)) f.query = ingredient;
      }
      needsSelection = parsed.inferredFood || meatFree;
      const hasFood =
        f.query ||
        f.cuisine ||
        restaurant ||
        /\b(?:light|dinner|lunch|breakfast|snack|surprise|popular|top rated|meal|food|kuch|khana|something spicy)\b/.test(
          s,
        );
      const hasLimits =
        priority ||
        f.diet ||
        f.budget !== undefined ||
        f.eta !== undefined ||
        f.excluded.length ||
        f.spice !== undefined ||
        f.unsupportedAllergy;
      if (!usual && !replace && !hasFood && !hasLimits && !follow) {
        state.topic = true;
        return ask(
          "What sounds good to you — something spicy, light or sweet?",
        );
      }
      const prior = prev.filters;
      if (prior) {
        inheritLimits(f, prior, !!(last || prev.options || prev.topic));
        if ((prev.topic || prev.options) && !replace && !usual) {
          if (!parsed.explicitQuantity)
            f.quantity = prior.quantity ?? f.quantity;
          f.spice ??= prior.spice;
        }
        if (prev.options && (!hasFood || follow) && !replace && !usual) {
          if (t.offerList && t.offerList !== prev.list?.id)
            return ask("Your list changed. Please ask for fresh options.");
          refinement = true;
          state.restrictIngredient =
            restrictIngredient || prev.restrictIngredient;
          state.omit = changeCuisine ? prev.list?.cuisines : prev.omit;
          f.query = restrictIngredient ? f.query : prior.query;
          f.cuisine = restrictIngredient ? undefined : prior.cuisine;
          if (
            /\b(?:cheaper|sasta)\b/.test(s) &&
            prev.list &&
            prev.optionIds?.length
          ) {
            const price = prev.list.prices[prev.optionIds[0]];
            f.budget = Math.min(
              f.budget ?? Infinity,
              cart.total + (price - 1) * (prior.quantity ?? 1),
            );
          }
          f.spice ??= prior.spice;
          if (!parsed.explicitQuantity) f.quantity = prior.quantity;
        }
      }
      state.filters = f;
      if (f.unsupportedAllergy)
        return refuse(
          "I cannot verify all these restrictions from the menu. Checkout is paused. Save your preferences to start over.",
        );
      if (parsed.inferredQuantity && !refinement && !usual && !replace)
        return ask(
          "How many portions should I look for? Please include the dish and quantity.",
        );
      if (f.eta !== undefined && (!Number.isSafeInteger(f.eta) || f.eta < 1))
        return refuse("Please specify a positive delivery time.");
      if (!replace && !hasFood && !usual && !refinement) {
        if (last && !compare) return await review(cart);
        if (
          !/\b(?:show|order|find|suggest|recommend|dikhao|spicy|teekha|mild)\b/.test(
            s,
          )
        ) {
          state.topic = true;
          return ask(
            "I’ll keep those limits in mind. What would you like to eat?",
          );
        }
      }
      if (usual) {
        const delivered = t.orders.find((o) => o.status === "DELIVERED");
        if (!delivered)
          return ask(
            "I don’t have a delivered order yet. Which cuisine do you prefer?",
          );
        if (delivered.items.length !== 1 || last)
          return ask(
            "Which dish from your last delivery should I find? I won’t combine orders automatically.",
          );
        const repeat = delivered.items[0];
        selected = (
          await call("get_menu", { restaurant_id: repeat.restaurant_id })
        ).dishes.find((d) => d.id === repeat.id);
        if (!selected || conflicts(selected, f))
          return refuse(
            "Your last dish is unavailable under your current preferences.",
          );
        f.quantity = repeat.quantity;
      }
      if (replace) {
        if (!last || cart.items.length !== 1)
          return ask("Which dish should I swap?");
        const target = s.match(/^swap (?:the )?(.+?) for (.+)$/);
        const requested = target && dishName(target[2]);
        if (
          (target &&
            !/^(it|that|this)$/.test(target[1]) &&
            !matchesTarget(last, target[1])) ||
          (!less && !requested) ||
          (/^swap\b/.test(s) && !target)
        )
          return ask("Which dish should replace the one in your cart?");
        if (less && !last.spice_level)
          return refuse("This dish is already at the minimum spice level.");
        f.query = requested || undefined;
        f.quantity = last.quantity;
      }
    }
    state.filters = f;
    if (!replace && cart.items.some((d) => conflicts(d, f)))
      return refuse(mismatch);
    const qty = f.quantity ?? 1;
    if (qty < 1 || qty > 100)
      return ask("How many portions would you like, between 1 and 100?");
    const spend = Math.min(t.profile.budget, f.budget ?? Infinity);
    const available = spend - (replace ? 0 : cart.total);
    const perItem = Math.floor(available / qty);
    const budgetWarning =
      qty > 1 &&
      items.some(
        (d) =>
          (!f.query || d.name.toLowerCase().includes(f.query.toLowerCase())) &&
          qty * d.price + (replace ? 0 : cart.total) > 2000,
      )
        ? " Totals over ₹2,000 require an extra confirmation."
        : "";
    if (perItem < minimumPrice) {
      if (!selected && !replace && !restaurant && (f.query || f.cuisine))
        remember([]);
      return refuse(
        "There is no meal within ₹" +
          Math.max(0, spend) +
          " for this quantity." +
          budgetWarning +
          " Would you like to change the dish or quantity?",
      );
    }
    if (!selected) {
      const baseline = process.env.GENIE_RANKING === "baseline";
      const sort_by = baseline ? "price" : priority;
      const ordered = (offers: Offer[]) =>
        baseline
          ? offers
              .slice()
              .sort((a, b) => a.price - b.price || b.rating - a.rating)
          : rank(offers, perItem, t.orders, f.spice, priority);
      const filters = {
        omit_cuisines: state.omit,
        query: restaurant || f.query,
        query_scope: restaurant ? ("restaurant" as const) : ("dish" as const),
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
      };
      const results = await call("search_restaurants", { ...filters, sort_by });
      const candidates = results.dishes.filter(
        (d) =>
          (!replace || d.id !== last?.id) &&
          (!f.query || d.name.toLowerCase().includes(f.query.toLowerCase())),
      );
      const choices = ordered(candidates);
      if (!choices.length) {
        let reason = restaurant
          ? "I couldn’t find a matching meal at that restaurant in " +
            t.profile.city +
            "."
          : shortage(t.profile, f, perItem, last?.restaurant_id);
        // Diagnose time separately without making a late dish selectable.
        // The original ETA remains in force for every offered alternative.
        if (
          f.eta !== undefined &&
          f.query &&
          !restaurant &&
          !replace &&
          !last
        ) {
          const nearest = (
            await call("search_restaurants", {
              ...filters,
              sort_by: "eta",
              max_eta_minutes: undefined,
              limit: 1,
            })
          ).dishes[0];
          if (nearest && nearest.eta_minutes > f.eta) {
            reason =
              nearest.name +
              " fits your other limits, but the fastest estimate is " +
              nearest.eta_minutes +
              " min. Your limit is " +
              f.eta +
              " min.";
          }
        }
        if (!replace && !usual && !restaurant && (f.query || f.cuisine)) {
          remember([]);
          const target = { query: f.query, cuisine: f.cuisine };
          const other = state.restrictIngredient
            ? []
            : (
                await call("search_restaurants", {
                  ...filters,
                  query: undefined,
                  cuisine: undefined,
                  related_to: target,
                  sort_by,
                })
              ).dishes;
          const alternatives = related(
            other,
            target,
            perItem,
            t.orders,
            t.taste,
            f.spice,
            priority,
          );
          if (alternatives.length) {
            const offers = alternatives.map((d) => d.dish);
            remember(offers);
            return finish({
              kind: "suggest",
              text:
                reason +
                budgetWarning +
                " These are different dishes for " +
                qty +
                " serving" +
                (qty === 1 ? "" : "s") +
                ". Which would you like? Nothing has been added.",
              offers,
              offer_quantity: qty,
              alternatives: Object.fromEntries(
                alternatives.map((a) => [a.dish.id, a.why]),
              ),
            });
          }
        }
        return refuse(
          reason +
            budgetWarning +
            " I couldn’t find a close alternative. Would you like to explore another category?",
        );
      }
      const top = choices.slice(0, 3);

      if (
        !replace &&
        !usual &&
        (compare ||
          needsSelection ||
          refinement ||
          /^(show|find|browse|suggest|recommend|explore|what|any|list|ideas|dikhao)|\bdikhao\b/.test(
            s,
          ))
      ) {
        remember(top);
        return finish({
          kind: "suggest",
          text:
            "Here are my picks in " +
            t.profile.city +
            ". They fit your profile and requested limits.",
          offer_quantity: qty,
          offers: top,
        });
      }
      selected = top[0];
    }
    if (selected.price > perItem || conflicts(selected, f))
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
}
