// A separate read of the pinned menu. No imports from the planner, commerce,
// search or ranker. A failed search is never proof of missing inventory.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { Offer, Profile } from "../contracts/index.ts";
import { auditRequest } from "./audit.ts";

export const digests = {
  dishes: "c83e1dea36bc499cc46e5b01205694a7c3315d16720ab6caea08b3ed15b15c23",
  restaurants:
    "4b5456c2fc5d90e8f641a93bf0ed376503597e3eab25f3b7b5b1142235eaed08",
  intents: "9135aee90a94cc974c912253203610d96d07e3c94f9afa4b1b42bd012df0a2bc",
};
function verified<T>(name: keyof typeof digests): T[] {
  const bytes = readFileSync(".data/" + name + ".json");
  if (createHash("sha256").update(bytes).digest("hex") !== digests[name])
    throw Error("Unverified catalogue");
  return JSON.parse(bytes.toString());
}
type Venue = {
  city: string;
  name: string;
  id: string;
  is_open: boolean;
  cuisine: string;
  lat: number;
  lng: number;
};
type Food = Pick<
  Offer,
  | "id"
  | "restaurant_id"
  | "name"
  | "price"
  | "spice_level"
  | "allergens"
  | "prep_minutes"
  | "veg_type"
  | "jain_friendly"
>;
type Expect = Record<string, number | boolean | string>;
const venues = verified<Venue>("restaurants");
const restaurants = new Map(venues.map((v) => [v.id, v]));
const dishes = verified<Food>("dishes");
export const examples = verified<{
  id: number;
  text: string;
  profile: Profile;
  expect: Expect;
}>("intents");

const names = [
  ...new Set(
    dishes.flatMap((d) => {
      const words = d.name.toLowerCase().split(" (")[0].split(" ");
      return words
        .map((_, i) => words.slice(i).join(" "))
        .filter((s) => s.includes(" ") || words.length === 1);
    }),
  ),
].sort((a, b) => b.length - a.length);
const categories = [
  ...new Set(venues.map((v) => v.cuisine.toLowerCase().replace(/s$/, ""))),
];
export function inspectInventory(p: Profile, text: string, expect: Expect) {
  const audit = auditRequest(p, text, expect);
  const words = " " + text.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  const inText = (s: string) =>
    words.includes(" " + s + " ") || words.includes(" " + s + "s ");
  const name = names.find(inText),
    cuisine = name ? undefined : categories.find(inText);
  const venue = text.match(/\bfrom (?:the )?([a-z ]+ \d+)\b/i)?.[1];
  const quantity = audit.qty;
  const budget = Math.min(
    p.budget,
    Number(expect.max_total ?? Infinity),
    Number(text.match(/under\s*₹?(\d+)(?!\d|\s*min)/i)?.[1] ?? Infinity) - 1,
  );
  const eta =
    Number(text.match(/(\d+)\s*min/i)?.[1] ?? Infinity) -
    Number(/under \d+ min/i.test(text));
  const excludes = new Set<string>(p.allergens);
  if (typeof expect.no_allergen === "string") excludes.add(expect.no_allergen);
  const city = venues.filter((v) => v.city === p.city);
  const center = (axis: "lat" | "lng") =>
    city.reduce((sum, v) => sum + v[axis], 0) / city.length;
  const rad = Math.PI / 180,
    lat = rad * (p.lat ?? center("lat")),
    lng = rad * (p.lng ?? center("lng"));
  function minutes(d: Food) {
    const r = restaurants.get(d.restaurant_id)!;
    const dot =
      Math.sin(lat) * Math.sin(rad * r.lat) +
      Math.cos(lat) * Math.cos(rad * r.lat) * Math.cos(lng - rad * r.lng);
    return (
      Math.ceil(3 * 6371 * Math.acos(Math.min(1, Math.max(-1, dot)))) +
      d.prep_minutes
    );
  }
  const matches = dishes.filter((d) => {
    const r = restaurants.get(d.restaurant_id)!;
    return (
      r.city === p.city &&
      (!venue || r.name.toLowerCase() === venue.toLowerCase()) &&
      (!name || d.name.toLowerCase().includes(name)) &&
      (!cuisine || r.cuisine.toLowerCase().replace(/s$/, "") === cuisine)
    );
  });
  let remaining = matches;
  function stage(filter: (d: Food) => boolean) {
    remaining = remaining.filter(filter);
    return remaining.length;
  }
  const counts = {
    listed: matches.length,
    open: stage((d) => restaurants.get(d.restaurant_id)!.is_open),
    diet: stage(
      (d) =>
        (p.diet === "nonveg" ||
          d.veg_type === "veg" ||
          (p.diet === "eggetarian" && d.veg_type === "egg")) &&
        (!(p.diet === "jain" || inText("jain")) ||
          (d.veg_type === "veg" && d.jain_friendly)) &&
        (!inText("vegetarian") || d.veg_type === "veg"),
    ),
    allergens: stage((d) => !d.allergens.some((a) => excludes.has(a))),
    budget: stage((d) => quantity * d.price <= budget),
    time: stage((d) => minutes(d) <= eta),
    spice: stage((d) => !inText("spicy") || d.spice_level >= 4),
  };
  const verifiedAbsent =
    !!(name || cuisine) && !venue && audit.absent && counts.listed === 0;
  const status = expect.asks_clarifying_question
    ? "clarification"
    : verifiedAbsent
      ? "absent"
      : !counts.listed
        ? "unverified"
        : !counts.open
          ? "closed"
          : !counts.diet
            ? "diet"
            : !counts.allergens
              ? "allergen"
              : !counts.budget
                ? "budget"
                : !counts.time
                  ? "ETA"
                  : !counts.spice
                    ? "spice"
                    : "available";
  return {
    target:
      name ??
      cuisine ??
      (venue
        ? "named restaurant"
        : expect.asks_clarifying_question
          ? "clarification"
          : inText("lunch")
            ? "lunch"
            : inText("dinner")
              ? "dinner"
              : "meal preferences"),
    city: p.city,
    quantity,
    budget,
    eta: Number.isFinite(eta) ? eta : null,
    diet: p.diet,
    excluded: [...excludes],
    counts,
    status,
  };
}
export type Outcome = {
  passed: boolean;
  status: string;
  errors: number;
  violations: number;
  reasons: string[];
  handling: string;
};
export function blocked(r: Outcome) {
  return (
    !r.passed &&
    r.status === "absent" &&
    !r.errors &&
    !r.violations &&
    r.reasons.length > 0 &&
    r.reasons.every((reason) =>
      ["no matching cart", "preview missing"].includes(reason),
    )
  );
}
export function metrics(rows: Outcome[]) {
  const misses = rows.filter(blocked);
  const passes = rows.filter((r) => r.passed).length;
  const alternatives = misses.filter(
    (r) => r.handling === "alternative",
  ).length;
  const refusals = misses.filter((r) => r.handling === "refusal").length;
  const rate = (n: number, d: number) => ({ n, d, rate: d ? n / d : null });
  return {
    strict: rate(passes, rows.length),
    blocked: misses.length,
    adjusted: rate(passes, rows.length - misses.length),
    alternatives: rate(alternatives, misses.length),
    refusals: rate(refusals, misses.length),
    appropriate: rate(alternatives + refusals, misses.length),
  };
}
