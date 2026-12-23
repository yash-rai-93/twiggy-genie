import { z } from "zod";
import { profile } from "./index.ts";

// Keep the browser independent of the server-only catalogue loader.
export const cuisines = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food",
] as const;
const favourites = z
  .array(z.enum(cuisines))
  .max(cuisines.length)
  .refine((values) => new Set(values).size === values.length);
const displayName = z
  .string()
  .regex(/^[^\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]*$/u)
  .trim()
  .min(1)
  .max(50);
const spice = z.enum(["mild", "medium", "spicy"]);
// A birthday recurs without a year. Leap day is a valid choice.
const birthday = z
  .strictObject({
    month: z.int().min(1).max(12),
    day: z.int().min(1).max(31),
  })
  .refine(
    ({ month, day }) =>
      day <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1],
  );
const version = z.int().nonnegative();
const decision = z.enum(["completed", "dismissed"]);

export const personalisation = z.strictObject({
  version,
  onboarding: decision.or(z.literal("pending")),
  display_name: displayName.optional(),
  birthday: birthday.optional(),
  favourite_cuisines: favourites,
  spice: spice.optional(),
});
export type Personalisation = z.infer<typeof personalisation>;

export const personalisationPatch = z
  .strictObject({
    expected_version: version,
    onboarding: decision.optional(),
    display_name: displayName.nullish(),
    birthday: birthday.nullish(),
    favourite_cuisines: favourites.optional(),
    spice: spice.nullish(),
    ordering: z
      .strictObject({
        profile,
        expected_cart_version: version,
        confirm_reset: z.literal(true),
      })
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 1);
export type PersonalisationPatch = z.infer<typeof personalisationPatch>;
