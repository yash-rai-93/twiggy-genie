import { randomUUID } from "node:crypto";
import type { Cart, Offer, Profile } from "../contracts/index.ts";
import { compatible, items, lookup, offerFor } from "../catalogue/index.ts";
import type { Constraints } from "./interpret.ts";
import type { Taste } from "../recommendations/related.ts";

export type Choices = {
  id: string;
  version: number;
  tastes: number;
  expires: number;
  prices: Record<string, number>;
  cuisines: string[];
};
export function snapshot(offers: Offer[], cart: Cart, taste?: Taste): Choices {
  return {
    id: randomUUID(),
    version: cart.version,
    tastes: taste?.version ?? 0,
    expires: Date.now() + 300000,
    prices: Object.fromEntries(offers.map((d) => [d.id, d.price])),
    cuisines: [...new Set(offers.map((d) => d.cuisine))],
  };
}
export function stale(list: Choices | undefined, cart: Cart, taste?: Taste) {
  return (
    !list ||
    list.version !== cart.version ||
    list.tastes !== (taste?.version ?? 0) ||
    list.expires <= Date.now()
  );
}
// Diagnose progressively, without quoting an unavailable price or assuming
// the first page from a limited search represents the whole city.
export function shortage(
  p: Profile,
  f: Constraints,
  cap: number,
  restaurant?: string,
) {
  const query = f.query?.toLowerCase(),
    cuisine = f.cuisine?.toLowerCase();
  let matches = items.filter((d) => {
    const venue = lookup(d.restaurant_id);
    return (
      venue.city === p.city &&
      (!query || d.name.toLowerCase().includes(query)) &&
      (!cuisine || venue.cuisine.toLowerCase().includes(cuisine))
    );
  });
  const subject = cuisine?.startsWith("dessert") ? "desserts" : "this dish";
  if (!matches.length)
    return "I couldn’t find " + subject + " on any menu in " + p.city + ".";
  if (restaurant)
    matches = matches.filter((d) => d.restaurant_id === restaurant);
  if (!matches.length)
    return "That dish isn’t on the menu at your cart’s restaurant.";
  matches = matches.filter((d) => lookup(d.restaurant_id).is_open);
  if (!matches.length)
    return "The restaurants listing that choice in " + p.city + " are closed.";
  matches = matches.filter(
    (d) => compatible(d, p.diet) && (!f.diet || compatible(d, f.diet)),
  );
  if (!matches.length)
    return "No open listing meets your dietary requirements.";
  matches = matches.filter(
    (d) =>
      !d.allergens.some(
        (a) => f.excluded.includes(a) || p.allergens.includes(a),
      ),
  );
  if (!matches.length)
    return "Every matching option lists an allergen you avoid.";
  matches = matches.filter((d) => d.price <= cap);
  if (!matches.length)
    return (
      "No match fits ₹" +
      Math.max(0, cap) +
      " per serving for " +
      (f.quantity ?? 1) +
      "."
    );
  const eta = f.eta;
  if (
    eta !== undefined &&
    matches.every((d) => offerFor(d.id, p).eta_minutes > eta)
  )
    return "No matching dish can arrive within " + eta + " minutes.";
  return "No match fits all your requested limits in " + p.city + ".";
}
