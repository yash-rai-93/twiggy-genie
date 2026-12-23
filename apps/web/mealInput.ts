import { allergy, type Profile } from "../../packages/contracts/index.ts";
import {
  mealRequest,
  type MealRequest,
  type MealLimits,
} from "../../packages/contracts/meals.ts";

export type Guest = {
  dish: string;
  diet: Profile["diet"];
  excluded: Profile["allergens"];
};
const amounts: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  ek: 1,
  do: 2,
  teen: 3,
  chaar: 4,
  char: 4,
  paanch: 5,
};
const split = /[,;+&]|\b(?:and|aur|plus|with)\b/;
export function mealRoute(message: string) {
  if (/\b(?:compare|comparison|versus|vs)\b/i.test(message)) return "compare";
  const s = message.toLowerCase().replace(/(\d),(\d{3})/g, "$1$2");
  if (
    /(?:[,;+&]|\b(?:and|aur|plus|with)\b)\s*(?:an?|one|two|three|four|five|ek|do|teen|chaar|char|paanch|\d+)\s+(?!min|rupee|ke |se )/i.test(
      s,
    ) ||
    /\b(?:pav bhaji|pani puri|biryani|dosa|pizza|burger|idli|vada pav|rice|naan|roti|paneer|pasta|noodles)\b.*(?:[,;+&]|\b(?:and|aur|plus|with)\b)\s*(?!no\b|without\b|avoid\b|under\b|within\b|in\b|budget\b)[a-z]/.test(
      s,
    )
  )
    return "plan";
}
const diets: Profile["diet"][] = ["nonveg", "eggetarian", "veg", "jain"];
function line(s: string, diner?: string) {
  const match = s
    .trim()
    .match(
      /^(\d+|an?|one|two|three|four|five|ek|do|teen|chaar|char|paanch)(?:\s*[x×]\s*|\s+)/,
    );
  const query = s
    .slice(match?.[0].length ?? 0)
    .trim()
    .replace(/\b(biriyani|biryanis)\b/g, "biryani");
  if (
    !query ||
    /\d|[₹;+&,]|\b(?:without|allerg\w*|no|avoid|and|with|except|instead|or|vegan|free|nahi|bina|people|diners?|persons?|six|seven|eight|nine|ten|half|double|couple)\b/.test(
      query,
    )
  )
    throw Error(
      "Use one dish and a whole quantity per line, like “2 pav bhaji”. Put exclusions at the end.",
    );
  return {
    query,
    quantity: match ? (amounts[match[1]] ?? Number(match[1])) : 1,
    ...(diner ? { diner } : {}),
  };
}
// Parse only the supported grammar. Unknown dish names reach the server intact.
// All diners share a basket so every exclusion applies to every dish.
export function parsePlan(
  message: string,
  guests: Guest[],
  profile: Profile,
  version: number,
  prior: MealLimits = {},
): MealRequest {
  let s = message
    .trim()
    .toLowerCase()
    .replace(/(\d),(\d{3})/g, "$1$2")
    .replace(/[?!.]+$/, "");
  if (
    /\b(?:remove|replace|cancel|swap|delete|instead of|do not|don't|vegan|not|except|versus|vs|allerg\w*|bina|nahi|free)\b/.test(
      s,
    )
  )
    throw Error(
      "For a new meal, list dishes to add and use “avoid” followed by menu allergens. Compare different restaurants for the same meal.",
    );
  const excluded = new Set([
    ...(prior.excluded_allergens ?? []),
    ...profile.allergens,
    ...guests.flatMap((g) => g.excluded),
  ]);
  let diet =
    diets[
      Math.max(
        diets.indexOf(prior.diet ?? "nonveg"),
        ...[profile, ...guests].map((g) => diets.indexOf(g.diet)),
      )
    ];
  const limits: MealRequest["limits"] = {};
  s = s.replace(
    /\b(?:(under|below|less than|within|in|up to|max|at most)\s+)?(\d+)\s*min(?:ute)?s?\b/g,
    (_, mode, n) => {
      if (limits.max_eta_minutes !== undefined)
        throw Error("Specify one delivery time.");
      limits.max_eta_minutes =
        Number(n) - Number(["under", "below", "less than"].includes(mode));
      return " ";
    },
  );
  s = s.replace(
    /(?:(?:\b(?:under|below|less than|within|budget(?: of)?|maximum|max|up to|at most)\s*(?:rs\.?|₹)?|₹|\brs\.?)\s*\d+(?:\s*(?:rupees?|rs|se kam))?|\b\d+\s*(?:ke andar|se kam|tak\b|rupees?|rs\b|rupaye))/g,
    (part) => {
      if (limits.max_total_inr !== undefined)
        throw Error("Specify one total budget.");
      limits.max_total_inr =
        Number(part.match(/\d+/)![0]) -
        Number(/under|below|less than|se kam/.test(part));
      return " ";
    },
  );
  const avoid = s.match(/\b(?:avoid|without|no|exclude)\s+(.+)$/);
  if (avoid) {
    for (const word of avoid[1].split(split)) {
      const key = word.trim().replace(/^(?:avoid|without|no|exclude)\s+/, "");
      if (!key) continue;
      if (key === "nuts" || key === "nut") {
        excluded.add("peanut");
        excluded.add("tree_nut");
        continue;
      }
      const r = allergy.safeParse(key);
      if (!r.success)
        throw Error(
          "I can’t verify that exclusion. Use listed allergens at the end, like “avoid peanuts”.",
        );
      excluded.add(r.data);
    }
    s = s.slice(0, avoid.index);
  }
  const objective =
    /\bcheapest\b/.test(s) && !/\bfastest\b/.test(s)
      ? "cheapest"
      : /\bfastest\b/.test(s) && !/\bcheapest\b/.test(s)
        ? "fastest"
        : /\b(?:rated|rating)\b/.test(s)
          ? "rating"
          : "balanced";
  s = s
    .replace(/\b(non[ -]?veg|veg(?:etarian)?|jain|eggetarian)\b/g, (m) => {
      const rule =
        m === "vegetarian" ? "veg" : (m.replace(/[ -]/, "") as Profile["diet"]);
      diet = diets[Math.max(diets.indexOf(diet), diets.indexOf(rule))];
      return ["nonveg", "veg"].includes(m) ? m : "";
    })
    .replace(
      /\b(?:compare|cheapest|fastest|best|top|rated|rating|options?|prices?|for|the|please|find|show|me|order|bring|get|add|i want|mujhe|chahiye)\b/g,
      " ",
    )
    .replace(/\s+/g, " ");
  s = s.replace(/\bveg (?!dum biryani|thali|hakka noodles|manchurian)/g, "");
  for (const field of ["max_total_inr", "max_eta_minutes"] as const)
    if (prior[field])
      limits[field] = Math.min(prior[field], limits[field] ?? Infinity);
  const lines = s
    .split(split)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => line(part, guests.length ? "You" : undefined));
  if (!lines.length) throw Error("Enter at least one dish for yourself.");
  guests.forEach((g, i) =>
    lines.push(line(g.dish.toLowerCase().trim(), "Guest " + (i + 1))),
  );
  const parsed = mealRequest.safeParse({
    lines,
    limits: { ...limits, diet, excluded_allergens: [...excluded] },
    objective,
    expected_version: version,
  });
  if (!parsed.success)
    throw Error(
      "Use 1–8 dish lines of up to 100 portions, a positive budget and a time up to 1,440 minutes.",
    );
  return parsed.data;
}
