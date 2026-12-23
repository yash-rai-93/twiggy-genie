import { z } from "zod";
import { inputs, offer, restaurant } from "./index.ts";

const list = z.strictObject({
  action: z.literal("list"),
  args: z.strictObject({}),
});
const search = z.strictObject({
  action: z.literal("search"),
  args: inputs.search_restaurants.extend({
    limit: z.int().min(1).max(5).default(5),
    allergens: inputs.search_restaurants.shape.allergens
      .unwrap()
      .max(20)
      .optional(),
  }),
});
const menu = z.strictObject({
  action: z.literal("menu"),
  args: inputs.get_menu,
});
export const playgroundRequest = z.discriminatedUnion("action", [
  list,
  search,
  menu,
]);
const meta = { source: z.literal("mcp"), elapsed_ms: z.int().nonnegative() };
const venue = restaurant.omit({ lat: true, lng: true });
export const playgroundResponse = z.discriminatedUnion("action", [
  list.extend({
    ...meta,
    tool: z.literal("tools/list"),
    result: z.object({
      tools: z
        .array(
          z.object({
            name: z.enum(Object.keys(inputs) as [string, ...string[]]),
            description: z.string().max(500),
            read_only: z.boolean(),
          }),
        )
        .length(8),
    }),
  }),
  search.extend({
    ...meta,
    tool: z.literal("search_restaurants"),
    result: z.object({
      restaurants: z.array(venue).max(5),
      dishes: z.array(offer).max(5),
    }),
  }),
  menu.extend({
    ...meta,
    tool: z.literal("get_menu"),
    result: z.object({ restaurant: venue, dishes: z.array(offer).max(100) }),
  }),
]);
export type PlaygroundRequest = z.input<typeof playgroundRequest>;
export type PlaygroundResponse = z.infer<typeof playgroundResponse>;
