import { z } from "zod";
export const cities = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;
export const diets = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const allergens = [
  "dairy",
  "peanut",
  "tree_nut",
  "soy",
  "egg",
  "gluten",
  "shellfish",
] as const;
export const status = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);
const text = z.string().trim().min(1).max(160),
  money = z.int().positive().max(1000000),
  coord = z.number();
const alias: Record<string, string> = {
  milk: "dairy",
  lactose: "dairy",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  tree_nuts: "tree_nut",
  eggs: "egg",
  soya: "soy",
  wheat: "gluten",
  prawn: "shellfish",
  shrimp: "shellfish",
};
export const allergy = text
  .transform((s) => s.toLowerCase().replace(/[- ]+/g, "_"))
  .transform((s) => (Object.hasOwn(alias, s) ? alias[s] : s))
  .pipe(z.enum(allergens));
export const profile = z
  .strictObject({
    city: z.enum(cities),
    diet: z.enum(diets),
    allergens: z.array(allergy).max(20).default([]),
    budget: money.default(500),
    address: text.optional(),
    lat: coord.min(-90).max(90).optional(),
    lng: coord.min(-180).max(180).optional(),
  })
  .refine(
    (p) => (p.lat === undefined) === (p.lng === undefined),
    "Provide both coordinates",
  );
export type Profile = z.infer<typeof profile>;
const rid = z.string().regex(/^R\d{3}$/),
  did = z.string().regex(/^D\d{4}$/),
  spice = z.int().min(0).max(5);
export const restaurant = z.object({
  id: rid,
  name: text,
  city: z.enum(cities),
  cuisine: text,
  rating: z.number(),
  is_open: z.boolean(),
  open_hours: text,
  price_band: z.int(),
  lat: coord,
  lng: coord,
});
export const dish = z.object({
  id: did,
  restaurant_id: rid,
  name: text,
  price: money,
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: spice,
  allergens: z.array(z.enum(allergens)),
  prep_minutes: z.int(),
  rating: z.number(),
});
export const offer = dish.extend({
  eta_minutes: z.int(),
  eligible: z.boolean(),
  reason: z.string().optional(),
  restaurant_name: text,
  cuisine: text,
});
export type Offer = z.infer<typeof offer>;
export const cart = z.object({
  items: z.array(offer.extend({ quantity: z.int() })),
  version: z.int(),
  total: z.int(),
  eta_minutes: z.int(),
});
export type Cart = z.infer<typeof cart>;
export const order = cart.extend({
  order_id: text,
  status,
  placed_at: z.number(),
  address: text,
});
export type Order = z.infer<typeof order>;
export const preview = cart.extend({
  confirmation_id: text,
  expires_at: z.number(),
  address: text,
  requires_second_confirmation: z.boolean(),
});
export type Preview = z.infer<typeof preview>;
export const filters = z.strictObject({
  related_to: z
    .strictObject({ query: text.optional(), cuisine: text.optional() })
    .optional()
    .describe(
      "Only relevant alternatives to this dish or cuisine. Never relax eligibility.",
    ),
  omit_cuisines: z.array(text).max(8).optional(),
  query: text.optional(),
  query_scope: z
    .enum(["dish", "restaurant", "any"])
    .optional()
    .describe(
      "Restrict query to dish names, restaurant names, or any field. Omit for dish-first matching.",
    ),
  sort_by: z
    .enum(["rating", "price", "eta"])
    .optional()
    .describe(
      "Sort eligible results by highest rating (default), lowest price or shortest delivery time before applying the limit.",
    ),
  cuisine: text.optional(),
  city: z.enum(cities).optional(),
  veg: z.boolean().optional(),
  diet: z.enum(diets).optional(),
  allergens: z.array(allergy).optional(),
  max_price: money.optional(),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.int().positive().optional(),
  min_spice: spice.optional(),
  max_spice: spice.optional(),
  restaurant_id: rid.optional(),
  limit: z.int().min(1).max(100).default(20),
});
export const inputs = {
  search_restaurants: filters,
  get_menu: z.strictObject({ restaurant_id: rid }),
  add_to_cart: z.strictObject({
    dish_id: did,
    quantity: z.int().min(0).max(100).default(1),
    mode: z.enum(["add", "set", "replace", "remove"]).default("add"),
    replace_dish_id: did.optional(),
    expected_version: z.int().optional(),
  }),
  view_cart: z.strictObject({}),
  preview_order: z.strictObject({ expected_version: z.int().optional() }),
  place_order: z.strictObject({ confirmation_id: text }),
  track_order: z.strictObject({ order_id: text }),
  cancel_order: z.strictObject({ order_id: text }),
};
export const outputs = {
  search_restaurants: z.object({
    restaurants: z.array(restaurant),
    dishes: z.array(offer),
  }),
  get_menu: z.object({ restaurant, dishes: z.array(offer) }),
  add_to_cart: cart,
  view_cart: cart,
  preview_order: preview,
  place_order: z.object({
    order: order.optional(),
    second_confirmation: preview.optional(),
  }),
  track_order: order,
  cancel_order: order,
};
export type Tool = keyof typeof inputs;
export type Call = <K extends Tool>(
  name: K,
  args: z.input<(typeof inputs)[K]>,
) => Promise<z.infer<(typeof outputs)[K]>>;
export type Trace = { tool: Tool; summary: string };
export type Reply = {
  text: string;
  offers?: Offer[];
  offer_quantity?: number;
  offer_list_id?: string;
  alternatives?: Record<string, string>;
  preview?: Preview;
  order?: Order;
  kind:
    "ask" | "suggest" | "preview" | "placed" | "refuse" | "status" | "updated";
  usage?: { input: number; output: number; model: string };
};
export const fixture = {
  diet: "veg",
  city: "Bengaluru",
  budget: 500,
  allergens: ["peanut"],
} as const;
