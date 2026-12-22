import { readFileSync } from "node:fs";
import { z } from "zod";
import {
  dish,
  restaurant,
  cities,
  type Profile,
  type Offer,
} from "../contracts/index.ts";
export class CommerceError extends Error {}
export function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw new CommerceError(message);
}
const read = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL("../../.data/" + name + ".json", import.meta.url),
      "utf8",
    ),
  );
// Parsing with a whitelist strips descriptions (including injected instructions).
export const places = restaurant.array().length(120).parse(read("restaurants"));
export const items = dish.array().length(3000).parse(read("dishes"));
const byId = new Map(places.map((r) => [r.id, r]));
const byDish = new Map(items.map((d) => [d.id, d]));
const centers = new Map(
  cities.map((c) => {
    const group = places.filter((r) => r.city === c);
    return [
      c,
      {
        lat: group.reduce((s, r) => s + r.lat, 0) / group.length,
        lng: group.reduce((s, r) => s + r.lng, 0) / group.length,
      },
    ];
  }),
);
export function lookup(id: string) {
  const r = byId.get(id);
  ensure(r, "Unknown restaurant");
  return r;
}
export function travel(r: z.infer<typeof restaurant>, p: Profile) {
  const center = centers.get(p.city)!;
  const rad = Math.PI / 180,
    lat = p.lat ?? center.lat,
    lng = p.lng ?? center.lng;
  const a =
    Math.sin(((lat - r.lat) * rad) / 2) ** 2 +
    Math.cos(lat * rad) *
      Math.cos(r.lat * rad) *
      Math.sin(((lng - r.lng) * rad) / 2) ** 2;
  return Math.ceil(2 * 6371 * Math.asin(Math.sqrt(Math.min(1, a))) * 3);
}
export function compatible(d: z.infer<typeof dish>, diet: Profile["diet"]) {
  return (
    diet === "nonveg" ||
    (diet === "jain"
      ? d.veg_type === "veg" && d.jain_friendly
      : d.veg_type === "veg" || (diet === "eggetarian" && d.veg_type === "egg"))
  );
}
export function offerFor(id: string, p: Profile): Offer {
  const d = byDish.get(id);
  ensure(d, "Unknown dish");
  const r = lookup(d.restaurant_id);
  const allergy = d.allergens.find((a) => p.allergens.includes(a));
  const reason = !r.is_open
    ? "Restaurant is closed"
    : r.city !== p.city
      ? "Outside your city"
      : !compatible(d, p.diet)
        ? "Conflicts with your diet"
        : allergy
          ? "Contains " + allergy
          : d.price > p.budget
            ? "Over budget"
            : undefined;
  return {
    ...d,
    restaurant_name: r.name,
    cuisine: r.cuisine,
    eta_minutes: d.prep_minutes + travel(r, p),
    eligible: !reason,
    ...(reason ? { reason } : {}),
  };
}
