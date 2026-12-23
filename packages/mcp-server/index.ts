import { mealRequest, mealResponse, mealCommit } from "../contracts/meals.ts";
import { quoteMeal, commitMeal } from "../commerce/meals.ts";
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { ZodType } from "zod";
import type { Request, Response } from "express";
import { inputs, outputs, type Tool, type Call } from "../contracts/index.ts";
import { execute } from "../commerce/index.ts";
import type { RedisLayer } from "../redis/index.ts";
import { CommerceError, offerFor } from "../catalogue/index.ts";
import type { Store } from "../../apps/server/store.ts";
import { Deadline, Unavailable, dependencyFailure } from "./failure.ts";
const descriptions: Record<Tool, string> = {
  search_restaurants:
    "Find eligible dishes and open restaurants matching the profile and optional constraints. Use query_scope=dish for a requested food, restaurant for a venue name. Prices are INR.",
  get_menu:
    "Read a restaurant menu including eligibility and estimated minutes. Do not order unavailable dishes.",
  add_to_cart:
    "Edit the user cart. Default mode adds portions, set changes quantity, replace swaps replace_dish_id and remove deletes. Invalidates any preview.",
  view_cart: "Read the current cart, totals in rupees, ETA and version.",
  preview_order:
    "Recheck the cart and display the exact total and address. Ask for explicit confirmation before placing.",
  place_order:
    "Use confirmation_id after consent. If second_confirmation is returned, ask again and use the new ID only after a separate yes.",
  track_order: "Read the current status of one of your orders.",
  cancel_order:
    "Cancel a placed or accepted order after a cancellation request.",
};
// Each HTTP request gets a new MCP server. Reuse only the static public
// schema descriptions. The original validator still runs on every call.
function toolSchema(schema: ZodType<Record<string, unknown>>) {
  const standard = schema["~standard"];
  function memoize(convert: typeof standard.jsonSchema.input) {
    let description: Record<string, unknown> | undefined;
    return (options: Parameters<typeof convert>[0]) => {
      if (options.target !== "draft-2020-12" || options.libraryOptions)
        return convert(options);
      return (description ??= convert(options));
    };
  }
  return {
    "~standard": {
      ...standard,
      jsonSchema: {
        input: memoize(standard.jsonSchema.input),
        output: memoize(standard.jsonSchema.output),
      },
    },
  };
}

const tools = (Object.keys(inputs) as Tool[]).map((name) => ({
  name,
  inputSchema: toolSchema(inputs[name]),
  outputSchema: toolSchema(outputs[name]),
}));

const extension = [
  {
    name: "quote_meal",
    description:
      "Compare complete additions to your cart. Read-only. Show all proposed changes and ask for consent.",
    inputSchema: toolSchema(mealRequest),
    outputSchema: toolSchema(mealResponse),
  },
  {
    name: "add_meal_to_cart",
    description:
      "After explicit consent to the selected quote and all changes, add its lines once. Reuse request_id for retries. Preview and order separately.",
    inputSchema: toolSchema(mealCommit),
    outputSchema: toolSchema(outputs.add_to_cart),
  },
] as const;
export function mcp(
  store: Store,
  uid: string,
  req: Request,
  res: Response,
  redis?: RedisLayer,
  meals = false,
) {
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: "twiggy-genie", version: "1.0.0" });
    for (const { name, inputSchema, outputSchema } of meals
      ? [...tools, ...extension]
      : tools) {
      const write = [
        "add_meal_to_cart",
        "add_to_cart",
        "preview_order",
        "place_order",
        "cancel_order",
      ].includes(name);
      server.registerTool(
        name,
        {
          description:
            "quote_meal" === name
              ? extension[0].description
              : name === "add_meal_to_cart"
                ? extension[1].description
                : descriptions[name],
          inputSchema,
          outputSchema,
          annotations: {
            readOnlyHint: !write,
            destructiveHint: name === "cancel_order" || name === "place_order",
            openWorldHint: false,
          },
        },
        async (args: Record<string, unknown>) => {
          try {
            // Resolve shared menu membership before the retryable Store callback.
            const menu =
              redis && name === "get_menu"
                ? await redis.menu(inputs.get_menu.parse(args).restaurant_id)
                : undefined;
            const data = await store.run(
              uid,
              (a) => {
                if (name === "quote_meal")
                  return quoteMeal(
                    a,
                    mealRequest.parse(args),
                    res.locals.mealKey,
                  );
                if (name === "add_meal_to_cart")
                  return commitMeal(
                    a,
                    mealCommit.parse(args),
                    res.locals.mealKey,
                  );
                return outputs[name].parse(
                  menu
                    ? {
                        restaurant: menu.restaurant,
                        dishes: menu.dishIds.map((id) =>
                          offerFor(id, a.profile),
                        ),
                      }
                    : execute(a, name, args),
                );
              },
              write,
              typeof args.order_id === "string"
                ? { id: args.order_id.trim() }
                : "none",
            );
            return {
              content: [{ type: "text" as const, text: JSON.stringify(data) }],
              structuredContent: data,
            };
          } catch (err) {
            return {
              isError: true,
              _meta: {
                "twiggy/error":
                  err instanceof CommerceError
                    ? "input"
                    : (dependencyFailure(err) ?? "internal"),
              },
              content: [
                {
                  type: "text" as const,
                  text:
                    err instanceof CommerceError
                      ? err.message
                      : "Tool request failed. Check your account and cart before retrying.",
                },
              ],
            };
          }
        },
      );
    }
    return server;
  });
  return toNodeHandler(handler)(req, res, req.body);
}
export async function connect(
  url: string,
  token: string,
  signal?: AbortSignal,
) {
  const client = new Client(
    { name: "genie", version: "1.0.0" },
    { versionNegotiation: { mode: "auto" } },
  );
  const deadline = { timeout: 15000, maxTotalTimeout: 15000, signal };
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(url), {
        fetch: (input, init) => {
          const timeout = signal ?? AbortSignal.timeout(deadline.timeout);
          return fetch(input, {
            ...init,
            signal: init?.signal
              ? AbortSignal.any([init.signal, timeout])
              : timeout,
          });
        },
        requestInit: { headers: { Authorization: "Bearer " + token } },
      }),
      deadline,
    );
  } catch (err) {
    await client.close();
    throw err;
  }
  async function invoke<K extends Tool>(
    name: K,
    args: Record<string, unknown>,
  ) {
    const result = await client.callTool({ name, arguments: args }, deadline);
    if (result.isError) {
      const kind = result._meta?.["twiggy/error"];
      if (kind === "timeout") throw new Deadline();
      if (kind === "unavailable") throw new Unavailable();
      if (kind === "internal") throw new Error("Tool request failed");
      throw new CommerceError(
        result.content.find((x) => x.type === "text")?.text ??
          "Could not complete request",
      );
    }
    return outputs[name].parse(result.structuredContent);
  }
  return { call: invoke as Call, client };
}
