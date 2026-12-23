import type { Offer, Order } from "../contracts/index.ts";
import type { Personalisation } from "../contracts/personalisation.ts";
import { rank } from "./index.ts";

export type Taste = Pick<
  Personalisation,
  "spice" | "favourite_cuisines" | "version"
>;
export type Target = { query?: string; cuisine?: string };
const sweet =
  /\b(?:desserts?|sweets?|jamun|rasmalai|brownie|chikki|custard|cake|ice cream|mithai|meetha)\b/;
const rice = /\b(?:rice|biryani|pulao|khichdi)\b/;
const handheld =
  /\b(?:pizza|burger|sandwich|roll|pav|paratha|dabeli|dosa|kulcha|wrap)\b/;
const ingredients =
  /\b(?:chicken|paneer|prawn|fish|crab|egg|mutton|dal|aloo|fruit|peanut|chocolate)\b/g;
const families = [
  [/\b(?:chaat|puri|dabeli|pav)\b/, "street snack"],
  [/\b(?:idli|upma|dosa|vada)\b/, "South Indian breakfast"],
  [/\b(?:salad|bowl|sprouts)\b/, "light meal"],
  [/\b(?:seafood|fish|prawn|crab)\b/, "seafood"],
  [
    /\b(?:noodles|manchurian|kung pao|schezwan|hakka|fried rice)\b/,
    "Indo-Chinese meal",
  ],
  [/\b(?:thali|khichdi|biryani|bowl)\b/, "one-dish meal"],
] as const;
export const threshold = 4;
// Only catalogue names and categories provide evidence. Never infer safety
// from these tags. Eligibility must already hold at search and at checkout.
export function relation(target: Target, d: Offer, tradeoff = false) {
  const query = target.query?.toLowerCase() ?? "";
  const cuisine = target.cuisine?.toLowerCase().replace(/s$/, "") ?? "";
  const name = d.name.toLowerCase().split(" (")[0],
    type = d.cuisine.toLowerCase().replace(/s$/, "");
  const wanted = query + " " + cuisine;
  const none = { score: 0, why: "" };
  if (sweet.test(wanted) !== sweet.test(name + " " + type)) return none;
  if (sweet.test(wanted))
    return { score: 6, why: "Another sweet option from the dessert menu" };
  const matches: string[] = [];
  let score = 0;
  const common = query
    .match(ingredients)
    ?.find((i) => name.split(" ").includes(i));
  if (common) {
    score += 8;
    matches.push("Also features " + common);
  }
  if (rice.test(query) && rice.test(name)) {
    score += 5;
    matches.push(
      query.includes("biryani") && name.includes("biryani")
        ? "Another style of biryani"
        : "Also rice-based",
    );
  }
  for (const [family, label] of families) {
    if (
      family.test(query) &&
      family.test(name) &&
      (!rice.test(query) || rice.test(name))
    ) {
      score += 4;
      matches.push("Similar " + label);
      break;
    }
  }
  if (handheld.test(query) && handheld.test(name)) {
    score += 4;
    matches.push("Another savoury handheld or flatbread option");
  }
  if (cuisine && type === cuisine) {
    score += query ? 2 : 5;
    matches.push("Same " + d.cuisine + " cuisine");
  }
  // A customer prioritising time or price for a flexible snack may also
  // compare savoury meals. Present the trade-off explicitly, never as a match.
  if (
    !score &&
    tradeoff &&
    handheld.test(query) &&
    !query.match(ingredients) &&
    !cuisine
  ) {
    return {
      score: 4,
      why: "Different savoury dish, ranked by your requested limit",
    };
  }
  return { score, why: matches.slice(0, 2).join(" · ") };
}

export function related(
  dishes: Offer[],
  target: Target,
  perItem: number,
  orders: Order[],
  taste?: Taste,
  spice?: number,
  priority?: "price" | "eta",
) {
  const prefer =
    spice ??
    (taste?.spice ? { mild: 1, medium: 3, spicy: 5 }[taste.spice] : undefined);
  const quality = rank(dishes, perItem, orders, prefer, priority);
  const picks = quality
    .map((dish, i) => {
      const match = relation(target, dish, !!priority);
      const favourite = taste?.favourite_cuisines.some(
        (c) => c === dish.cuisine,
      );
      return {
        dish,
        why: match.why + (favourite ? " · Favourite cuisine" : ""),
        relevance: match.score,
        score:
          match.score +
          Number(!!favourite) * 0.75 +
          (quality.length - i) / (quality.length + 1),
      };
    })
    .filter((p) => p.relevance >= threshold);
  return picks
    .sort(
      (a, b) =>
        (priority === "price"
          ? a.dish.price - b.dish.price
          : priority === "eta"
            ? a.dish.eta_minutes - b.dish.eta_minutes
            : 0) ||
        b.score - a.score ||
        a.dish.id.localeCompare(b.dish.id),
    )
    .slice(0, 3);
}
