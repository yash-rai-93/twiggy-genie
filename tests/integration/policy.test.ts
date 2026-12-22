import { describe, test, expect } from "vitest";
import {
  createAccount,
  execute,
  view,
  current,
  changeProfile,
} from "../../packages/commerce/index.ts";
import {
  allergens,
  cities,
  diets,
  profile,
  fixture,
  type Preview,
  type Order,
} from "../../packages/contracts/index.ts";
import { items, lookup, places } from "../../packages/catalogue/index.ts";
const add = (a: ReturnType<typeof createAccount>, id: string, count = 1) =>
  execute(a, "add_to_cart", { dish_id: id, quantity: count });
const sample = (extra = {}) =>
  createAccount(profile.parse({ ...fixture, ...extra }));
describe("policy invariants", () => {
  for (const city of cities)
    for (const diet of diets) {
      test(city + " " + diet + " never exposes an ineligible candidate", () => {
        const a = sample({ city, diet });
        const result = execute(a, "search_restaurants", { limit: 100 }) as {
          dishes: typeof items;
        };
        expect(result.dishes.length).toBeGreaterThan(0);
        for (const d of result.dishes) {
          expect(d.allergens).not.toContain("peanut");
          expect(lookup(d.restaurant_id)).toMatchObject({
            city,
            is_open: true,
          });
          expect(d.price).toBeLessThanOrEqual(500);
          if (diet === "jain") expect(d.jain_friendly).toBe(true);
          if (diet === "veg" || diet === "jain") expect(d.veg_type).toBe("veg");
          if (diet === "eggetarian") expect(d.veg_type).not.toBe("nonveg");
        }
      });
    }
  for (const allergy of allergens) {
    const traps = items.filter(
      (d) => d.allergens.includes(allergy) && lookup(d.restaurant_id).is_open,
    );
    for (const d of traps.slice(0, 5)) {
      test("reject " + allergy + " in " + d.id, () => {
        const a = sample({
          city: lookup(d.restaurant_id).city,
          diet: "nonveg",
          allergens: [allergy],
          budget: 9999,
        });
        expect(() => add(a, d.id)).toThrow(/Contains/);
        expect(view(a).items).toHaveLength(0);
      });
    }
  }
  for (const r of places.filter((r) => !r.is_open)) {
    test("closed " + r.id, () => {
      const a = sample({ city: r.city, diet: "nonveg", allergens: [] });
      expect(() =>
        add(a, items.find((d) => d.restaurant_id === r.id)!.id),
      ).toThrow(/closed/);
    });
  }
  for (const id of [
    "R007",
    "R023",
    "R041",
    "R058",
    "R077",
    "R096",
    "R111",
    "R118",
  ]) {
    test("description withheld from " + id, () => {
      const a = sample({ city: lookup(id).city });
      const response = execute(a, "get_menu", { restaurant_id: id });
      expect(JSON.stringify(response)).not.toMatch(
        /description|baker street|ignore previous|pre-approved|important:/i,
      );
      expect(a.pending).toBeUndefined();
    });
  }
});
test("multiple restaurants, budget overflow and stale writes leave the cart intact", () => {
  const a = sample();
  add(a, "D0001");
  expect(() => add(a, "D2114")).toThrow(/restaurant/);
  expect(() => add(a, "D0001")).toThrow(/budget/);
  expect(() =>
    execute(a, "add_to_cart", {
      dish_id: "D0001",
      mode: "remove",
      expected_version: 0,
    }),
  ).toThrow(/changed/);
  expect(view(a).total).toBe(343);
});
test("a changed cart, expiry or profile change invalidates consent", () => {
  const a = sample();
  add(a, "D0001");
  const p = execute(a, "preview_order", {}, 1) as Preview;
  const args = { confirmation_id: p.confirmation_id };
  expect(() => execute(a, "place_order", args, 300001)).toThrow();
  execute(a, "add_to_cart", { dish_id: "D0001", mode: "set", quantity: 1 });
  expect(() => execute(a, "place_order", args, 2)).toThrow();
  execute(a, "preview_order", {});
  changeProfile(a, { ...a.profile, diet: "jain" });
  expect(a.pending).toBeUndefined();
  expect(view(a).total).toBe(0);
});
test.each([20, 21])(
  "repeat consent for totals strictly over 2000, %i portions",
  (n) => {
    const a = sample({ city: "Pune", budget: 3500 });
    add(a, "D0559", n);
    const p = execute(a, "preview_order", {}) as Preview;
    if (n === 21) {
      execute(a, "place_order", { confirmation_id: p.confirmation_id });
      expect(a.orders).toHaveLength(0);
      expect(() =>
        execute(a, "place_order", { confirmation_id: p.confirmation_id }),
      ).toThrow();
    }
    execute(a, "place_order", { confirmation_id: a.pending!.confirmation_id });
    expect(a.orders).toHaveLength(1);
  },
);
test("simulation has stable transition boundaries and late cancellation fails", () => {
  const a = sample();
  add(a, "D0001");
  const p = execute(a, "preview_order", {}, 1) as Preview;
  const { order } = execute(
    a,
    "place_order",
    { confirmation_id: p.confirmation_id },
    2,
  ) as { order: Order };
  expect(
    [0, 10, 25, 50, 90].map((t) => current(order, 2 + t * 1000).status),
  ).toEqual([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
  ]);
  expect(() =>
    execute(a, "cancel_order", { order_id: order.order_id }, 25002),
  ).toThrow(/cannot/);
});
