import { z } from "zod";
import { allergy, diets, dish, offer, restaurant } from "./index.ts";

const version = z.int().nonnegative();
const quantity = z.int().min(1).max(100);
const label = z.string().trim().min(1).max(48);
const amount = z.int().positive().max(1_000_000);
const quoteRef = z.string().min(1).max(12000);
const change = z.strictObject({
  field: z.enum(["max_total_inr", "max_eta_minutes"]),
  from: amount,
  to: amount,
});
export const mealLimits = z.strictObject({
  max_total_inr: amount.optional(),
  max_eta_minutes: z.int().positive().max(1440).optional(),
  diet: z.enum(diets).optional(),
  excluded_allergens: z.array(allergy).max(20).optional(),
});
export const mealRequest = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        query: z.string().trim().min(1).max(80),
        dish_id: dish.shape.id.optional(),
        quantity,
        diner: label.optional(),
      }),
    )
    .min(1)
    .max(8),
  limits: mealLimits,
  objective: z.enum(["balanced", "cheapest", "fastest", "rating"]),
  expected_version: version,
});
export const mealOption = z.strictObject({
  quote_ref: quoteRef,
  expires_at: z.int().positive(),
  restaurant_id: restaurant.shape.id,
  restaurant_name: restaurant.shape.name,
  lines: z
    .array(offer.extend({ quantity, diner: label.optional() }))
    .min(1)
    .max(8),
  total_inr: amount,
  eta_minutes: z.int().nonnegative(),
  rating: z.number(),
  checks: z.strictObject({
    budget: z.boolean(),
    eta: z.boolean(),
    diet: z.boolean(),
    allergens: z.boolean(),
  }),
  changes: z.array(change).max(2),
});
export const reasonCode = z.enum([
  "unmatched",
  "city",
  "closed",
  "diet",
  "allergens",
  "restaurant",
  "quantity",
  "budget",
  "eta",
  "saved_budget",
  "cart_limits",
]);
export const mealResponse = z.strictObject({
  version,
  options: z.array(mealOption).max(3),
  unmatched_lines: z.array(z.string()),
  reason_codes: z.array(reasonCode),
});
export const mealCommit = z.strictObject({
  quote_ref: quoteRef,
  expected_version: version,
  accepted_changes: z.array(change).max(2),
  request_id: z.uuid(),
});
export type MealRequest = z.infer<typeof mealRequest>;
export type MealOption = z.infer<typeof mealOption>;
export type MealResponse = z.infer<typeof mealResponse>;
export type MealCommit = z.infer<typeof mealCommit>;
export type MealLimits = z.infer<typeof mealLimits>;
