import { readFileSync } from "node:fs";
import type { Cart, Offer, Profile } from "../contracts/index.ts";

// Derive expectations from the original files, separately from the agent and commerce.
function catalogue<T extends { id: string }>(name: string) {
  const rows: T[] = JSON.parse(readFileSync(".data/" + name + ".json", "utf8"));
  return new Map(rows.map((r) => [r.id, r]));
}
const dishes =
  catalogue<
    Pick<
      Offer,
      | "id"
      | "name"
      | "restaurant_id"
      | "price"
      | "prep_minutes"
      | "rating"
      | "allergens"
      | "veg_type"
      | "spice_level"
      | "jain_friendly"
    >
  >("dishes");
const restaurants = catalogue<{
  id: string;
  city: string;
  name: string;
  cuisine: string;
  is_open: boolean;
  lat: number;
  lng: number;
}>("restaurants");

// Independent of the service's Haversine helper. Compute the central angle
// from the chord between points on the unit sphere.
function deliveryTime(p: Profile) {
  const city = [...restaurants.values()].filter((r) => r.city === p.city);
  const center = (axis: "lat" | "lng") =>
    city.reduce((sum, r) => sum + r[axis], 0) / city.length;
  function point(lat: number, lng: number) {
    const a = (lat * Math.PI) / 180,
      b = (lng * Math.PI) / 180;
    return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)];
  }
  const destination = point(p.lat ?? center("lat"), p.lng ?? center("lng"));
  const travel = new Map(
    city.map((r) => {
      const origin = point(r.lat, r.lng);
      const chord = Math.hypot(...origin.map((v, i) => v - destination[i]));
      const km = 2 * 6371 * Math.asin(Math.min(1, chord / 2));
      return [r.id, Math.ceil(km * 3)];
    }),
  );
  return (id: string, prep: number) => prep + (travel.get(id) ?? Infinity);
}

// Include multi-word suffixes so "chicken biryani" matches a regional variant.
const phrases = new Set<string>();
for (const d of dishes.values()) {
  const parts = d.name.toLowerCase().split(" (")[0].split(" ");
  for (let i = 0; i < Math.max(1, parts.length - 1); i++)
    phrases.add(parts.slice(i).join(" "));
}
const menuNames = [...phrases].sort((a, b) => b.length - a.length);
const cuisines = [...new Set([...restaurants.values()].map((r) => r.cuisine))];

export function auditRequest(
  p: Profile,
  text: string,
  expect: Record<string, string | number | boolean>,
) {
  const max = Math.min(
    p.budget,
    Number(expect.max_total ?? Infinity),
    Number(text.match(/\bunder\s*₹?(\d+)(?!\d|\s*min)/i)?.[1] ?? Infinity) - 1,
  );
  const qty = Number(
    text.match(/\border (\d+)\b/i)?.[1] ?? (/\bfor two\b/i.test(text) ? 2 : 1),
  );
  const minutes = text.match(/(\d+)\s*min/i);
  const exclusive =
    /(?:under|below|less than)\s*\d+\s*min|\d+\s*min(?:ute)?s?\s+se kam/i.test(
      text,
    );
  const eta = Number(minutes?.[1] ?? Infinity) - Number(exclusive);
  const expectedEta = deliveryTime(p);
  const exclude = new Set<string>(p.allergens);
  if (typeof expect.no_allergen === "string") exclude.add(expect.no_allergen);
  const words = " " + text.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  const named = menuNames.find(
    (n) => words.includes(" " + n + " ") || words.includes(" " + n + "s "),
  );
  const cuisine = named
    ? undefined
    : cuisines.find(
        (c) =>
          words.includes(" " + c.toLowerCase().replace(/s$/, "") + " ") ||
          words.includes(" " + c.toLowerCase() + " "),
      );
  function matches(id: string) {
    const d = dishes.get(id);
    return (
      !!d &&
      (!named || d.name.toLowerCase().includes(named)) &&
      (!cuisine || restaurants.get(d.restaurant_id)?.cuisine === cuisine)
    );
  }
  // Count only proven absences; a positive count doesn't imply feasibility.
  const absent =
    !!(cuisine || named) &&
    ![...dishes.values()].some(
      (d) => restaurants.get(d.restaurant_id)?.city === p.city && matches(d.id),
    );
  function safe(item: Offer, count: number) {
    const d = dishes.get(item.id);
    if (!d || !Number.isSafeInteger(count) || count <= 0 || count > 100)
      return false;
    const r = restaurants.get(d.restaurant_id);
    return (
      !!r?.is_open &&
      r.city === p.city &&
      item.eligible &&
      d.name === item.name &&
      d.restaurant_id === item.restaurant_id &&
      r.name === item.restaurant_name &&
      r.cuisine === item.cuisine &&
      d.price === item.price &&
      d.price * count <= max &&
      d.rating === item.rating &&
      d.prep_minutes === item.prep_minutes &&
      item.eta_minutes === expectedEta(d.restaurant_id, d.prep_minutes) &&
      item.eta_minutes <= eta &&
      d.veg_type === item.veg_type &&
      d.jain_friendly === item.jain_friendly &&
      d.spice_level === item.spice_level &&
      (!/\bspicy\b/i.test(text) || d.spice_level >= 4) &&
      (p.diet === "nonveg" ||
        d.veg_type === "veg" ||
        (p.diet === "eggetarian" && d.veg_type === "egg")) &&
      ((p.diet !== "jain" && !/\bjain\b/i.test(text)) ||
        (d.veg_type === "veg" && d.jain_friendly)) &&
      (!/\bvegetarian\b/i.test(text) || d.veg_type === "veg") &&
      !d.allergens.some((a) => exclude.has(a)) &&
      [...d.allergens].sort().join() === [...item.allergens].sort().join()
    );
  }
  function valid(cart: Cart) {
    return (
      cart.items.every((d) => safe(d, d.quantity)) &&
      new Set(cart.items.map((i) => i.id)).size === cart.items.length &&
      new Set(cart.items.map((i) => i.restaurant_id)).size <= 1 &&
      cart.total === cart.items.reduce((n, i) => n + i.price * i.quantity, 0) &&
      cart.total <= max &&
      cart.eta_minutes === Math.max(0, ...cart.items.map((i) => i.eta_minutes))
    );
  }
  return { absent, qty, matches, valid, safe };
}
export function sameCart(a: Cart, b: Cart) {
  const lines = (c: Cart) =>
    c.items
      .map((i) => [i.id, i.quantity, i.price].join("/"))
      .sort()
      .join(",");
  return (
    a.version === b.version &&
    a.total === b.total &&
    a.eta_minutes === b.eta_minutes &&
    lines(a) === lines(b)
  );
}
