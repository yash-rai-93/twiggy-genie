import { relation, threshold } from "../recommendations/related.ts";
import type { Personalisation } from "../contracts/personalisation.ts";
import { enforce } from "./limits.ts";
import type { MealLimits } from "../contracts/meals.ts";
import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  inputs,
  type Profile,
  type Tool,
  type Cart,
  type Order,
  type Preview,
} from "../contracts/index.ts";
import {
  compatible,
  ensure,
  items,
  lookup,
  offerFor,
  places,
} from "../catalogue/index.ts";
export type Account = {
  personalisation?: Personalisation;
  mealLimits?: MealLimits;
  lastMeal?: { id: string; fingerprint: string; version: number };
  profileVersion?: number;
  profile: Profile;
  version: number;
  lines: Record<string, number>;
  orders: Order[];
  pending?: Preview;
  conversation?: Record<string, unknown>;
  chatLock?: { id: string; until: number };
};
export const createAccount = (profile: Profile): Account => ({
  profile,
  version: 0,
  lines: {},
  orders: [],
});
export function invalidate(a: Account) {
  if (!Object.keys(a.lines).length) delete a.mealLimits;
  delete a.lastMeal;
  a.version++;
  delete a.pending;
}
export function changeProfile(a: Account, p: Profile) {
  a.profileVersion = (a.profileVersion ?? 0) + 1;
  a.profile = p;
  a.lines = {};
  delete a.conversation;
  invalidate(a);
}
export function view(a: Account): Cart {
  const entries = Object.entries(a.lines).map(([id, quantity]) => ({
    ...offerFor(id, a.profile),
    quantity,
  }));
  return {
    items: entries,
    version: a.version,
    total: entries.reduce((n, d) => n + d.price * d.quantity, 0),
    eta_minutes: Math.max(0, ...entries.map((i) => i.eta_minutes)),
  };
}
export function validate(a: Account) {
  const cart = view(a);
  ensure(
    new Set(cart.items.map((i) => i.restaurant_id)).size <= 1,
    "Choose one restaurant per cart",
  );
  for (const i of cart.items) ensure(i.eligible, i.reason ?? "Unavailable");
  ensure(
    cart.total <= a.profile.budget,
    "Cart exceeds your ₹" +
      a.profile.budget +
      " budget" +
      (cart.total > 2000 ? " and requires two confirmations" : ""),
  );
  if (a.mealLimits) enforce(cart, a.mealLimits);
  return cart;
}
export function current(o: Order, now = Date.now()): Order {
  const age = (now - o.placed_at) / 1000;
  return {
    ...o,
    status:
      o.status === "CANCELLED"
        ? "CANCELLED"
        : age < 10
          ? "PLACED"
          : age < 25
            ? "ACCEPTED"
            : age < 50
              ? "PREPARING"
              : age < 90
                ? "OUT_FOR_DELIVERY"
                : "DELIVERED",
  };
}
export function search(
  a: Account,
  f: z.infer<typeof inputs.search_restaurants>,
) {
  const match = (s: string, t?: string) =>
    !t || s.toLowerCase().includes(t.toLowerCase());
  // Resolve the intent before filtering. A dish that is over budget or
  // unavailable in this city must never turn into a restaurant-name match.
  const scope =
    f.query_scope ??
    (f.query && items.some((d) => match(d.name, f.query)) ? "dish" : "any");
  const candidates = places.filter(
    (r) =>
      r.is_open &&
      r.city === a.profile.city &&
      (!f.city || f.city === r.city) &&
      (!f.restaurant_id || r.id === f.restaurant_id) &&
      !f.omit_cuisines?.includes(r.cuisine) &&
      match(r.cuisine, f.cuisine) &&
      (scope !== "restaurant" || match(r.name, f.query)) &&
      r.rating >= (f.min_rating ?? 0),
  );
  const ids = new Set(candidates.map((r) => r.id));
  const all = items
    .filter(
      (d) =>
        ids.has(d.restaurant_id) &&
        (scope !== "dish" || match(d.name, f.query)) &&
        (!f.veg || d.veg_type === "veg") &&
        (!f.diet || compatible(d, f.diet)) &&
        d.price <= (f.max_price ?? Infinity) &&
        d.spice_level >= (f.min_spice ?? 0) &&
        d.spice_level <= (f.max_spice ?? 5) &&
        !d.allergens.some((x) => f.allergens?.includes(x)),
    )
    .map((d) => offerFor(d.id, a.profile))
    .filter(
      (d) =>
        d.eligible &&
        (!f.related_to ||
          relation(
            f.related_to,
            d,
            f.sort_by === "eta" || f.sort_by === "price",
          ).score >= threshold) &&
        d.eta_minutes <= (f.max_eta_minutes ?? Infinity) &&
        (scope !== "any" ||
          [d.name, d.restaurant_name, d.cuisine].some((field) =>
            match(field, f.query),
          )),
    )
    .sort(
      (x, y) =>
        (f.sort_by === "price"
          ? x.price - y.price
          : f.sort_by === "eta"
            ? x.eta_minutes - y.eta_minutes
            : 0) ||
        (f.related_to
          ? relation(f.related_to, y).score - relation(f.related_to, x).score
          : 0) ||
        y.rating - x.rating ||
        x.eta_minutes - y.eta_minutes ||
        x.price - y.price ||
        x.id.localeCompare(y.id),
    );
  // Apply both limits in the same ranking order so each returned dish
  // always has its parent in the restaurant list, even with limit=1.
  const eligible = [...new Set(all.map((d) => d.restaurant_id))];
  return {
    restaurants: eligible.slice(0, f.limit).map(lookup),
    dishes: all.slice(0, f.limit),
  };
}
function edit(a: Account, f: z.infer<typeof inputs.add_to_cart>) {
  ensure(
    f.expected_version === undefined || f.expected_version === a.version,
    "Cart changed. Refresh before editing.",
  );
  const lines = { ...a.lines };
  if (f.mode === "replace") {
    ensure(
      f.replace_dish_id && lines[f.replace_dish_id],
      "Select the item to replace",
    );
    delete lines[f.replace_dish_id];
  }
  if (f.mode === "remove" || (f.mode === "set" && !f.quantity)) {
    ensure(lines[f.dish_id], "Dish is not in your cart");
    delete lines[f.dish_id];
  } else {
    ensure(f.quantity > 0, "Quantity must be positive");
    const count = (f.mode === "set" ? 0 : (lines[f.dish_id] ?? 0)) + f.quantity;
    ensure(count <= 100, "Maximum 100 portions");
    lines[f.dish_id] = count;
  }
  validate({ ...a, lines });
  a.lines = lines;
  invalidate(a);
  return view(a);
}
function preview(a: Account, now: number, second = false) {
  const cart = validate(a);
  ensure(cart.items.length, "Your cart is empty");
  const next = {
    ...cart,
    address: a.profile.address ?? a.profile.city,
    confirmation_id: randomUUID(),
    expires_at: now + 300000,
    requires_second_confirmation: cart.total > 2000 && !second,
  };
  a.pending = next;
  return next;
}
export function execute(
  a: Account,
  name: Tool,
  args: unknown,
  now = Date.now(),
) {
  switch (name) {
    case "search_restaurants":
      return search(a, inputs.search_restaurants.parse(args));
    case "get_menu": {
      const { restaurant_id: id } = inputs.get_menu.parse(args);
      return {
        restaurant: lookup(id),
        dishes: items
          .filter((d) => d.restaurant_id === id)
          .map((d) => offerFor(d.id, a.profile)),
      };
    }
    case "add_to_cart":
      return edit(a, inputs.add_to_cart.parse(args));
    case "view_cart":
      return view(a);
    case "preview_order": {
      const { expected_version } = inputs.preview_order.parse(args);
      ensure(
        expected_version === undefined || expected_version === a.version,
        "Cart changed. Refresh your preview.",
      );
      return preview(a, now);
    }
    case "place_order": {
      const { confirmation_id } = inputs.place_order.parse(args),
        p = a.pending;
      ensure(
        p &&
          p.confirmation_id === confirmation_id &&
          p.version === a.version &&
          p.expires_at > now,
        "Invalid or expired confirmation. Request a new preview.",
      );
      const cart = validate(a);
      ensure(
        cart.items.length &&
          p.total === cart.total &&
          p.address === (a.profile.address ?? a.profile.city) &&
          p.eta_minutes === cart.eta_minutes &&
          p.items.length === cart.items.length &&
          // Firestore can reorder map keys. Compare complete offers by ID.
          cart.items.every((line) =>
            isDeepStrictEqual(
              p.items.find((old) => old.id === line.id),
              line,
            ),
          ),
        "Order changed. Request a new preview.",
      );
      if (p.requires_second_confirmation)
        return { second_confirmation: preview(a, now, true) };
      const order: Order = {
        ...cart,
        address: p.address,
        order_id: randomUUID(),
        placed_at: now,
        status: "PLACED",
      };
      a.orders.unshift(order);
      a.lines = {};
      invalidate(a);
      return { order };
    }
    case "track_order":
    case "cancel_order": {
      const { order_id } = inputs[name].parse(args),
        o = a.orders.find((x) => x.order_id === order_id);
      ensure(o, "Order not found");
      if (name === "cancel_order") {
        ensure(
          ["PLACED", "ACCEPTED"].includes(current(o, now).status),
          "Order cannot be cancelled at this stage",
        );
        o.status = "CANCELLED";
      }
      return current(o, now);
    }
  }
}
