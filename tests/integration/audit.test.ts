import { test, expect } from "vitest";
import { auditRequest, sameCart } from "../../packages/evals/audit.ts";
import { profile, fixture, outputs } from "../../packages/contracts/index.ts";
import { createAccount, execute, view } from "../../packages/commerce/index.ts";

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
