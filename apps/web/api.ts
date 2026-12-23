import { mealLimits, type MealLimits } from "../../packages/contracts/meals.ts";
import {
  profile,
  cart,
  order,
  type Profile,
  type Cart,
  type Order,
} from "../../packages/contracts/index.ts";
export type Snapshot = {
  registered?: true;
  groups_enabled?: boolean;
  meal_limits?: MealLimits;
  profile: Profile;
  cart: Cart;
  orders: Order[];
};
export const token = () => sessionStorage.getItem("twiggy") || "";
// Async UI work can outlive a guest-to-account transition in the same tab.
// Compare generations without retaining a bearer in component state.
let generation = 0;
export const sessionGeneration = () => generation;
const listeners = new Set<() => void>();
export function watchSession(onChange: () => void) {
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}
export function remember(value: string) {
  if (value !== token()) {
    generation++;
    sessionStorage.removeItem("twiggy-table");
    sessionStorage.setItem("twiggy", value);
    for (const notify of listeners) notify();
  }
}
export async function request(
  path: string,
  data?: unknown,
  method?: string,
  signal?: AbortSignal,
) {
  const session = token();
  const response = await fetch("/api/" + path, {
    method: method ?? (data ? "POST" : "GET"),
    body: data ? JSON.stringify(data) : undefined,
    headers: {
      "content-type": "application/json",
      Authorization: "Bearer " + session,
    },
    signal,
  });
  if (!response.ok) {
    if (response.status === 401 && session === token()) {
      remember("");
      sessionStorage.removeItem("email");
      throw new Error("Session expired. Refresh to start again.");
    }
    const body = await response.json().catch(() => null);
    throw Object.assign(new Error(body?.error ?? "Try again shortly."), {
      status: response.status,
    });
  }
  return response;
}
export function api(path: "state"): Promise<Snapshot>;
export function api(
  path: "auth/guest" | "auth/signup" | "auth/login" | "token",
  data: object,
): Promise<{ token: string }>;
export function api(
  path: "auth/logout" | "cart",
  data: object,
): Promise<unknown>;
export function api(
  path: "profile",
  data: Profile,
  method: "PUT",
): Promise<unknown>;
export async function api(
  path: string,
  data?: unknown,
  method?: string,
): Promise<unknown> {
  const r = await request(path, data, method);
  if (r.status === 204) return {};
  const value = await r.json();
  if (path === "state") {
    if (!Array.isArray(value?.orders))
      throw Error("Unable to read order history.");
    return {
      registered: value.registered === true ? true : undefined,
      groups_enabled:
        typeof value.groups_enabled === "boolean"
          ? value.groups_enabled
          : undefined,
      meal_limits: mealLimits.optional().parse(value.meal_limits),
      profile: profile.parse(value.profile),
      cart: cart.parse(value.cart),
      orders: order.array().parse(value.orders),
    };
  }
  if (
    (path === "token" ||
      (path.startsWith("auth/") && path !== "auth/logout")) &&
    !value?.token
  )
    throw Error("No session token received.");
  return value;
}
export async function orderPage(signal: AbortSignal, cursor?: string) {
  const query = new URLSearchParams({ limit: "10" });
  if (cursor) query.set("cursor", cursor);
  const response = await request("orders?" + query, undefined, "GET", signal);
  const value = await response.json();
  if (
    value.next_cursor !== null &&
    (typeof value.next_cursor !== "string" ||
      !value.next_cursor ||
      value.next_cursor === cursor)
  )
    throw Error("Unable to read the next page.");
  return {
    orders: order.array().parse(value.orders),
    cursor: value.next_cursor as string | null,
  };
}

export async function events(
  path: string,
  body: object | undefined,
  receive: (name: string, data: any) => void,
  signal?: AbortSignal,
) {
  const stream = (
    await request(path, body, undefined, signal)
  ).body!.pipeThrough(new TextDecoderStream());
  const reader = stream.getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop()!;
    for (const block of chunks) {
      const [name, value] = block.split("\n");
      const data = JSON.parse(value.slice(6));
      if (name === "event: failure") throw new Error(data);
      receive(name.slice(7), data);
    }
  }
}
