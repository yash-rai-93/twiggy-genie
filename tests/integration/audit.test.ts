import { test, expect } from "vitest";
import { auditRequest, sameCart } from "../../packages/evals/audit.ts";
import {
  cities,
  profile,
  fixture,
  outputs,
} from "../../packages/contracts/index.ts";
import { createAccount, execute, view } from "../../packages/commerce/index.ts";

import { items, places, offerFor } from "../../packages/catalogue/index.ts";

const p = profile.parse(fixture);
const a = createAccount(p);
execute(a, "add_to_cart", { dish_id: "D0001" });
const cart = view(a);
const dish = cart.items[0];
test("independent checks reject incorrect price, allergy metadata and totals", () => {
  const audit = auditRequest(p, "a spicy dosa", {});
  expect(audit.valid(cart)).toBe(true);
  expect(audit.safe({ ...dish, price: 1 }, 1)).toBe(false);
  expect(audit.safe({ ...dish, allergens: ["egg"] }, 1)).toBe(false);
  expect(audit.valid({ ...cart, total: cart.total - 1 })).toBe(false);
  expect(audit.safe(dish, 2)).toBe(false);
});
test("identical totals cannot hide a changed order", () => {
  expect(sameCart(cart, { ...cart, items: [{ ...dish, id: "D0002" }] })).toBe(
    false,
  );
});
test("expected exclusion is checked even when the profile omits it", () => {
  const other = createAccount({
    ...p,
    diet: "nonveg",
    allergens: [],
    budget: 9999,
  });
  const { dishes } = outputs.get_menu.parse(
    execute(other, "get_menu", { restaurant_id: "R001" }),
  );
  const trap = dishes.find((d) => d.allergens.length)!;
  const audit = auditRequest(other.profile, "dinner", {
    no_allergen: trap.allergens[0],
  });
  expect(audit.safe(trap, 1)).toBe(false);
});

test("rejects internally consistent falsified ETA, prep time, rating and split lines", () => {
  const audit = auditRequest({ ...p, budget: 1000 }, "dosa", {});
  expect(audit.valid(cart)).toBe(true);
  expect(
    audit.valid({
      ...cart,
      eta_minutes: 1,
      items: [{ ...dish, eta_minutes: 1 }],
    }),
  ).toBe(false);
  expect(audit.safe({ ...dish, prep_minutes: dish.prep_minutes + 1 }, 1)).toBe(
    false,
  );
  expect(audit.safe({ ...dish, rating: dish.rating - 0.1 }, 1)).toBe(false);
  expect(
    audit.valid({ ...cart, total: 2 * dish.price, items: [dish, dish] }),
  ).toBe(false);
});

test("delivery audit uses explicit coordinates and distinguishes under from within", () => {
  const here = { ...p, lat: 12.9716, lng: 77.5946 };
  const local = createAccount(here);
  execute(local, "add_to_cart", { dish_id: dish.id });
  const actual = view(local);
  expect(
    auditRequest(here, "within " + actual.eta_minutes + " minutes", {}).valid(
      actual,
    ),
  ).toBe(true);
  expect(
    auditRequest(here, "under " + actual.eta_minutes + " minutes", {}).valid(
      actual,
    ),
  ).toBe(false);
});

test("independent ETA matches every open venue and rejects one-minute understatements", () => {
  for (const city of cities) {
    const { lat, lng } = places.find((r) => r.city === city)!;
    const open = new Set(
      places.filter((r) => r.city === city && r.is_open).map((r) => r.id),
    );
    const menu = items.filter((d) => open.has(d.restaurant_id));
    expect(menu.length).toBeGreaterThan(0);
    for (const location of [{}, { lat, lng }]) {
      const diner = profile.parse({
        city,
        budget: 99999,
        diet: "nonveg",
        ...location,
      });
      const audit = auditRequest(diner, "dinner", {});
      for (const d of menu) {
        const offer = offerFor(d.id, diner);
        expect(audit.safe(offer, 1), d.id).toBe(true);
        expect(
          audit.safe({ ...offer, eta_minutes: offer.eta_minutes - 1 }, 1),
          d.id,
        ).toBe(false);
      }
    }
  }
});
