import { z } from "zod";
import {
  cart,
  cities,
  dish,
  filters,
  offer,
  preview,
  status,
} from "./index.ts";

const id = z.uuid();
const version = z.int().nonnegative();
const quantity = z.int().min(1).max(100);
const name = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[\p{L}\p{M}\p{N} .'-]+$/u);
const line = z.strictObject({ dish_id: dish.shape.id, quantity });
export const createGroup = z.strictObject({
  name,
  restaurant_id: dish.shape.restaurant_id,
  budget: z.int().positive().max(1000000),
  copy: z
    .strictObject({
      expected_version: version,
      items: z.array(line).min(1).max(25),
    })
    .optional(),
});
export const joinGroup = z.strictObject({
  invite: z.string().regex(/^[0-9a-f-]{36}\.[\w-]{43}$/),
  name,
});
export const groupVersion = z.strictObject({ expected_version: version });
export const groupAction = z.discriminatedUnion("action", [
  groupVersion.extend({
    action: z.literal("set"),
    dish_id: dish.shape.id,
    quantity: z.int().min(0).max(100),
  }),
  groupVersion.extend({ action: z.literal("ready"), ready: z.boolean() }),
  groupVersion.extend({ action: z.literal("remove"), member_id: id }),
  groupVersion.extend({
    action: z.enum(["leave", "lock", "reopen", "preview"]),
  }),
  groupVersion.extend({ action: z.literal("approve"), confirmation_id: id }),
]);
export const groupSnapshot = z.strictObject({
  id,
  version,
  expires_at: z.int(),
  restaurant_id: dish.shape.restaurant_id,
  city: z.enum(cities),
  budget: z.int(),
  total: z.int(),
  remaining: z.int(),
  phase: z.enum(["open", "locked", "placed"]),
  me: id,
  members: z.array(
    z.strictObject({
      member_id: id,
      name,
      host: z.boolean(),
      ready: z.boolean(),
      items: cart.shape.items,
      subtotal: z.int(),
    }),
  ),
  preview: preview.optional(),
  status: status.optional(),
});
export type GroupSnapshot = z.infer<typeof groupSnapshot>;
export type GroupAction = z.infer<typeof groupAction>;
export const suggestionRequest = z.strictObject({
  filters: filters.omit({ limit: true }).default({}),
  quantity: quantity.default(1),
  group_id: id.optional(),
});
export const observation = z.strictObject({
  condition: z.enum(["rain", "heat", "other"]),
  observed_at: z.int().nonnegative(),
});
export const suggestions = z.strictObject({
  city: z.enum(cities),
  local_minutes: z.int().min(0).max(1439),
  weather: observation.nullable(),
  remaining: z.int(),
  offers: z.array(offer),
});
export type Suggestions = z.infer<typeof suggestions>;
