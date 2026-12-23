import { compatible, ensure } from "../catalogue/index.ts";
import type { Cart, Offer, Profile } from "../contracts/index.ts";
import type { MealLimits } from "../contracts/meals.ts";

// Diet eligibility sets are nested in compatible(). Never loosen a prior basket.
const diets: Profile["diet"][] = ["nonveg", "eggetarian", "veg", "jain"];
export function combine(
  previous: MealLimits = {},
  next: MealLimits,
): MealLimits {
  const result: MealLimits = {};
  for (const field of ["max_total_inr", "max_eta_minutes"] as const) {
    const limit = Math.min(
      previous[field] ?? Infinity,
      next[field] ?? Infinity,
    );
    if (Number.isFinite(limit)) result[field] = limit;
  }
  if (previous.diet || next.diet)
    result.diet =
      diets[
        Math.max(
          diets.indexOf(previous.diet ?? "nonveg"),
          diets.indexOf(next.diet ?? "nonveg"),
        )
      ];
  const allergens = [
    ...new Set([
      ...(previous.excluded_allergens ?? []),
      ...(next.excluded_allergens ?? []),
    ]),
  ].sort();
  if (allergens.length) result.excluded_allergens = allergens;
  return result;
}
export function conflict(d: Offer, limits: MealLimits) {
  if (limits.diet && !compatible(d, limits.diet)) return "diet";
  if (d.allergens.some((x) => limits.excluded_allergens?.includes(x)))
    return "allergens";
}
export function enforce(cart: Cart, limits: MealLimits) {
  ensure(
    !cart.items.some((d) => conflict(d, limits)),
    "Dish conflicts with meal diet or allergens",
  );
  ensure(
    cart.total <= (limits.max_total_inr ?? Infinity),
    "Cart exceeds meal budget",
  );
  ensure(
    cart.eta_minutes <= (limits.max_eta_minutes ?? Infinity),
    "Cart exceeds meal delivery time",
  );
}
