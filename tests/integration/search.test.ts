import { expect, test } from "vitest";
import { createAccount, search } from "../../packages/commerce/index.ts";
import { fixture, profile, filters } from "../../packages/contracts/index.ts";

const account = createAccount(profile.parse(fixture));
function find(values: unknown) {
  return search(account, filters.parse(values));
}

test("a dosa query matches dishes, even with a dessert shop named Dosa Junction", () => {
  const { dishes } = find({ query: "DoSa", max_price: 349 });
  expect(dishes.length).toBeGreaterThan(0);
  expect(dishes.every((d) => /dosa/i.test(d.name) && d.price < 350)).toBe(true);
  expect(find({ query: "dosa", max_price: 150 })).toEqual({
    restaurants: [],
    dishes: [],
  });
  expect(find({ query: "dosa", restaurant_id: "R007" }).dishes).toEqual([]);
});
test("the client can explicitly distinguish a restaurant from a dish", () => {
  const restaurant = find({
    query: "Dosa Junction 7",
    query_scope: "restaurant",
  });
  expect(restaurant.restaurants.map((r) => r.id)).toEqual(["R007"]);
  expect(restaurant.dishes.length).toBeGreaterThan(0);
  expect(find({ query: "Dosa Junction 7" })).toEqual(restaurant);
  expect(
    find({ query: "Dosa Junction 7", query_scope: "dish" }).dishes,
  ).toHaveLength(0);
  expect(
    find({ query: "dosa", query_scope: "any", restaurant_id: "R007" }).dishes
      .length,
  ).toBeGreaterThan(0);
});
test.each([1, 2, 3, 10, 20, 100])(
  "all dishes have their parent under limit %i",
  (limit) => {
    const result = find({ limit });
    expect(result.dishes).toHaveLength(limit);
    expect(result.restaurants.length).toBeLessThanOrEqual(limit);
    const ids = new Set(result.restaurants.map((r) => r.id));
    expect(result.dishes.every((d) => ids.has(d.restaurant_id))).toBe(true);
  },
);

test.each([
  ["Mumbai", "price", "price", 114],
  ["Bengaluru", "eta", "eta_minutes", 17],
] as const)(
  "sort eligible %s results by %s before truncation",
  (city, sort_by, field, minimum) => {
    const a = createAccount(profile.parse({ city, diet: "veg", budget: 2000 }));
    const defaults = search(a, filters.parse({ limit: 100 }));
    expect(defaults).toEqual(
      search(a, filters.parse({ sort_by: "rating", limit: 100 })),
    );
    expect(Math.min(...defaults.dishes.map((d) => d[field]))).toBeGreaterThan(
      minimum,
    );
    const first = search(a, filters.parse({ sort_by, limit: 1 }));
    expect(first.dishes).toHaveLength(1);
    expect(first.dishes[0][field]).toBe(minimum);
    expect(first.restaurants[0].id).toBe(first.dishes[0].restaurant_id);
    const list = search(a, filters.parse({ sort_by, limit: 100 }));
    const values = list.dishes.map((d) => d[field]);
    expect(values).toEqual([...values].sort((x, y) => x - y));
  },
);
