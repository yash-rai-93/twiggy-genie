import { createServer } from "node:http";
import { playground, PlaygroundLimit } from "../../apps/server/playground.ts";
import { Deadline, Unavailable } from "../../packages/mcp-server/failure.ts";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createApp } from "../../apps/server/app.ts";
import { Store } from "../../apps/server/store.ts";
import { items, lookup } from "../../packages/catalogue/index.ts";
import { createAccount, execute, view } from "../../packages/commerce/index.ts";
import { commitMeal, quoteMeal } from "../../packages/commerce/meals.ts";
import { cart, inputs, profile } from "../../packages/contracts/index.ts";
import {
  mealResponse,
  type MealRequest,
  type MealOption,
} from "../../packages/contracts/meals.ts";
import { playgroundResponse } from "../../packages/contracts/playground.ts";
import { connect } from "../../packages/mcp-server/index.ts";

const store = new Store();
const other = process.env.FIRESTORE_EMULATOR_HOST ? new Store() : store;
const listeners = [store, other].map((s) =>
  createApp(s).listen(0, "127.0.0.1"),
);
beforeAll(async () => {
  for (const server of listeners)
    if (!server.listening) await once(server, "listening");
});
afterAll(() => {
  for (const server of listeners) {
    server.closeAllConnections();
    server.close();
  }
});
const base = (i = 0) =>
  "http://127.0.0.1:" + (listeners[i].address() as AddressInfo).port;
const defaults = profile.parse({
  city: "Bengaluru",
  diet: "veg",
  allergens: ["peanut"],
  address: "private location",
});
const meal: MealRequest = {
  lines: [
    { query: "Pav Bhaji", quantity: 2, diner: "First" },
    { query: "Pani Puri", quantity: 1, diner: "Second" },
  ],
  limits: { max_eta_minutes: 30 },
  expected_version: 0,
  objective: "cheapest",
};
const quote = "/api/meal-quotes",
  add = "/api/cart/meal",
  play = "/api/playground/run";
const post = (token: string, path: string, body: object, i = 0) =>
  fetch(base(i) + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
  });
async function guest() {
  const { token } = await store.fresh(defaults, "web");
  const { uid } = (await store.authenticate(token))!;
  return { token, uid, state: () => store.run(uid, (a) => a, false, "recent") };
}
async function options(token: string, body: MealRequest = meal) {
  const response = await post(token, quote, body);
  expect(response.status).toBe(200);
  return mealResponse.parse(await response.json());
}
const accept = (option: MealOption, expected_version = 0) => ({
  quote_ref: option.quote_ref,
  request_id: randomUUID(),
  expected_version,
  accepted_changes: option.changes,
});

// This multi-session case includes cold emulator startup and 15+ HTTP
// exchanges, including two competing Firestore transactions.
test("complete regulars, exact time and budget consent, retries and session isolation", async () => {
  const { token, uid, state } = await guest();
  const before = await state();
  const result = await options(token, {
    ...meal,
    limits: { ...meal.limits, max_total_inr: 270 },
  });
  expect(await state()).toEqual(before);
  expect(result.reason_codes).toEqual(["budget", "eta"]);
  const first = result.options[0];
  expect(first).toMatchObject({
    restaurant_id: "R109",
    total_inr: 276,
    eta_minutes: 31,
    lines: [
      { id: "D2724", quantity: 2, diner: "First" },
      { id: "D2707", quantity: 1, diner: "Second" },
    ],
    checks: { budget: false, eta: false, diet: true, allergens: true },
    changes: [
      { field: "max_total_inr", from: 270, to: 276 },
      { field: "max_eta_minutes", from: 30, to: 31 },
    ],
  });
  expect(
    Buffer.from(first.quote_ref.split(".")[0], "base64url").toString(),
  ).not.toMatch(/First|Second|private location|peanut/);
  const body = accept(first);
  for (const foreign of [
    (await guest()).token,
    (await store.issue(uid, "web")).token,
  ]) {
    expect((await post(foreign, add, body)).status).toBe(404);
  }
  expect(
    (await post(token, add, { ...body, quote_ref: body.quote_ref + "x" }))
      .status,
  ).toBe(404);
  for (const accepted_changes of [
    [],
    first.changes.slice(1),
    [first.changes[0], { ...first.changes[1], to: 50 }],
  ]) {
    expect((await post(token, add, { ...body, accepted_changes })).status).toBe(
      409,
    );
  }
  expect(await state()).toEqual(before);
  const responses = await Promise.all(
    [0, 1].map((i) => post(token, add, body, i)),
  );
  for (const response of responses) {
    expect(response.status).toBe(200);
    expect(cart.parse(await response.json())).toMatchObject({
      version: 1,
      total: 276,
    });
  }
  expect((await state()).lines).toEqual({ D2724: 2, D2707: 1 });
  expect((await post(token, add, accept(first))).status).toBe(409);
  expect(
    (await post(token, add, { ...body, accepted_changes: [] })).status,
  ).toBe(409);
  expect((await post(token, quote, meal)).status).toBe(409);
  expect((await post(token, "/api/cart", { dish_id: "D2707" })).status).toBe(
    400,
  );
  expect(
    (await options(token, { ...meal, limits: {}, expected_version: 1 }))
      .reason_codes,
  ).toContain("cart_limits");
}, 15000);

test("include the existing cart and invalidate its preview only on successful commit", async () => {
  const { token, uid, state } = await guest();
  await store.run(
    uid,
    (a) => {
      execute(a, "add_to_cart", { dish_id: "D2707" });
      execute(a, "preview_order", {});
    },
    true,
  );
  const before = await state();
  const request = { ...meal, expected_version: 1 };
  const { options: choices } = await options(token, request);
  expect(choices[0].total_inr).toBe(368);
  expect(await state()).toEqual(before);
  const attempts = await Promise.all(
    [0, 1].map((i) => post(token, add, accept(choices[0], 1), i)),
  );
  expect(attempts.map((r) => r.status).sort()).toEqual([200, 409]);
  const after = await state();
  expect(after).toMatchObject({
    lines: { D2707: 2, D2724: 2 },
    version: 2,
    orders: [],
  });
  expect(after.pending).toBeUndefined();
  expect(() =>
    execute(after, "place_order", {
      confirmation_id: before.pending!.confirmation_id,
    }),
  ).toThrow();
});

test("no partial solutions, incompatible variants, hidden budget or diet overrides", () => {
  const a = createAccount(defaults);
  const run = (
    lines: MealRequest["lines"],
    limits: MealRequest["limits"] = {},
  ) => quoteMeal(a, { ...meal, lines, limits }, "session");
  const line = (query: string, dish_id?: string, quantity = 1) => ({
    query,
    dish_id,
    quantity,
  });
  for (const [reason, lines] of [
    ["unmatched", [meal.lines[0], line("not a dish")]],
    ["unmatched", [line("Pani Puri", "D2724")]],
    ["diet", [line("Chicken Kathi Roll", "D2702")]],
    ["allergens", [line("Dabeli", "D2708")]],
    ["restaurant", [line("Pav Bhaji", "D2724"), line("Medu Vada", "D2106")]],
    ["saved_budget", [line("Pav Bhaji", "D2724", 6)]],
  ] as const) {
    expect(
      run([...lines], { diet: "nonveg", max_total_inr: 1000 }),
    ).toMatchObject({ options: [], reason_codes: [reason] });
  }
  expect(
    run(meal.lines, { excluded_allergens: ["gluten"] }).reason_codes,
  ).toContain("allergens");
  expect(run(meal.lines, { diet: "jain" }).reason_codes).toContain("diet");
  a.profile = { ...defaults, budget: 50000 };
  expect(
    run([line("Pav Bhaji", "D2724", 100), line("Pav Bhaji", "D2724")])
      .reason_codes,
  ).toEqual(["quantity"]);
  expect(view(a)).toMatchObject({ total: 0, version: 0 });
});

test("stale quotes reject expiry, concurrent chat, allergy, availability and price changes atomically", () => {
  const a = createAccount({ ...defaults });
  const first = quoteMeal(a, meal, "session", 100).options[0];
  const body = accept(first);
  const commit = (now = 101) => commitMeal(a, body, "session", now);
  expect(() => commit(first.expires_at)).toThrow(/fresh quote/);
  a.chatLock = { id: "in progress", until: 150 };
  expect(() => commit()).toThrow();
  delete a.chatLock;
  a.profile.allergens = ["gluten"];
  expect(() => commit()).toThrow();
  a.profile.allergens = [];
  const dish = items.find((d) => d.id === "D2707")!,
    price = dish.price;
  const venue = lookup("R109");
  try {
    dish.price++;
    expect(() => commit()).toThrow();
    dish.price = price;
    venue.is_open = false;
    expect(() => commit()).toThrow();
  } finally {
    dish.price = price;
    venue.is_open = true;
  }
  expect(view(a)).toMatchObject({ version: 0, total: 0 });
});

test("meal limits survive standard edits, preview and placement and clear on checkout", () => {
  const a = createAccount({
    ...defaults,
    diet: "nonveg",
    budget: 5000,
    allergens: [],
  });
  const request = {
    ...meal,
    lines: [{ query: "Pav Bhaji", dish_id: "D2724", quantity: 23 }],
    limits: {
      diet: "veg",
      excluded_allergens: ["peanut"],
      max_eta_minutes: 31,
    },
  } satisfies MealRequest;
  commitMeal(a, accept(quoteMeal(a, request, "session").options[0]), "session");
  for (const dish_id of ["D2701", "D2702", "D2714"])
    expect(() => execute(a, "add_to_cart", { dish_id })).toThrow(/meal/);
  execute(a, "preview_order", {});
  const confirm = () =>
    execute(a, "place_order", { confirmation_id: a.pending!.confirmation_id });
  expect(confirm()).toHaveProperty("second_confirmation");
  expect(a.orders).toHaveLength(0);
  expect(confirm()).toHaveProperty("order");
  expect(a.mealLimits).toBeUndefined();
  expect(a.orders).toHaveLength(1);
});

test("opt-in SDK discovery and cart write leave the standard eight tools unchanged", async () => {
  const { token, uid, state } = await guest();
  const personal = (await store.issue(uid, "mcp")).token;
  const { client } = await connect(base() + "/mcp/meals", personal);
  try {
    const tools = (await client.listTools()).tools;
    expect(tools).toHaveLength(10);
    expect(
      tools.find((t) => t.name === "quote_meal")?.annotations?.readOnlyHint,
    ).toBe(true);
    const result = await client.callTool({
      name: "quote_meal",
      arguments: meal,
    });
    const first = mealResponse.parse(result.structuredContent).options[0];
    expect(first).toMatchObject({ total_inr: 276, eta_minutes: 31 });
    expect((await state()).version).toBe(0);
    const body = accept(first);
    expect((await post(token, add, body)).status).toBe(404);
    const response = await client.callTool({
      name: "add_meal_to_cart",
      arguments: body,
    });
    expect(response.structuredContent).toMatchObject({
      total: 276,
      version: 1,
    });
  } finally {
    await client.close();
  }
});

test("web scopes, strict input and blocked playground actions fail before dispatch", async () => {
  const { token, uid, state } = await guest();
  const guestEval = (await store.fresh(defaults, "eval")).token;
  const personal = (await store.issue(uid, "mcp")).token;
  for (const path of [quote, add, play]) {
    expect((await post("", path, {})).status).toBe(401);
    for (const restricted of [guestEval, personal])
      expect((await post(restricted, path, {})).status).toBe(403);
    expect((await post(token, path, { ...meal, uid })).status).toBe(400);
  }
  expect((await post(guestEval, "/mcp/meals", {})).status).toBe(403);
  const before = await state();
  const spy = vi.spyOn(store, "run");
  try {
    for (const body of [
      ...[
        ...Object.keys(inputs),
        "quote_meal",
        "add_meal_to_cart",
        "call",
        "mutate",
      ].map((action) => ({ action, args: {} })),
      { action: "list", args: { url: "https://example.invalid" } },
      { action: "search", args: { uid } },
      { action: "search", args: { limit: 6 } },
      { action: "menu", args: { restaurant_id: "R109", token: "forbidden" } },
    ])
      expect((await post(token, play, body)).status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  } finally {
    spy.mockRestore();
  }
  expect(await state()).toEqual(before);
});

test("playground reflects SDK results, strips coordinates and preserves pending consent and orders", async () => {
  const { token, uid, state } = await guest();
  await store.run(
    uid,
    (a) => {
      for (let i = 0; i < 2; i++) {
        execute(a, "add_to_cart", { dish_id: "D2707" });
        execute(a, "preview_order", {});
        if (!i)
          execute(a, "place_order", {
            confirmation_id: a.pending!.confirmation_id,
          });
      }
    },
    true,
  );
  const before = await state();
  const { client, call } = await connect(base() + "/mcp", token);
  try {
    const tools = (await client.listTools()).tools;
    expect(tools).toHaveLength(8);
    for (const body of [
      { action: "list", args: {} },
      { action: "search", args: { query: "Pav Bhaji", limit: 3 } },
      { action: "menu", args: { restaurant_id: "R109" } },
    ]) {
      const response = await post(token, play, body);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const json = await response.json();
      expect(JSON.stringify(json)).not.toMatch(
        /"lat"|"lng"|private location|"confirmation_id"|mealKey/,
      );
      const result = playgroundResponse.parse(json);
      if (result.action === "list")
        expect(result.result.tools.map((t) => t.name)).toEqual(
          tools.map((t) => t.name),
        );
      else if (result.action === "menu")
        expect(result.result.dishes).toEqual(
          (await call("get_menu", result.args)).dishes,
        );
      else {
        expect(result.result.dishes).toHaveLength(3);
        expect(result.result.dishes).toEqual(
          (await call("search_restaurants", result.args)).dishes,
        );
      }
      expect(await state()).toEqual(before);
    }
  } finally {
    await client.close();
  }
  expect(
    (
      await post(token, play, {
        action: "menu",
        args: { restaurant_id: "R999" },
      })
    ).status,
  ).toBe(400);
});

test("playground reports dependency timeout, unavailability and per-user throttling", async () => {
  const { token, state } = await guest();
  const before = await state();
  const spy = vi.spyOn(store, "run");
  try {
    for (const [code, status] of [
      [4, 504],
      [14, 503],
    ]) {
      spy.mockRejectedValueOnce(
        Object.assign(new Error("sensitive detail"), { code }),
      );
      const r = await post(token, play, {
        action: "search",
        args: { query: "Pav Bhaji" },
      });
      expect(r.status).toBe(status);
      expect(await r.text()).not.toContain("sensitive detail");
    }
  } finally {
    spy.mockRestore();
  }
  for (let i = 0; i < 28; i++)
    expect((await post(token, play, {})).status).toBe(400);
  expect((await post(token, play, { action: "list", args: {} })).status).toBe(
    429,
  );
  expect(await state()).toEqual(before);
});

test("deterministic comparison prioritizes strict choices and names the binding time", () => {
  const a = createAccount(defaults);
  const strict = {
    ...meal,
    limits: { max_eta_minutes: 31, max_total_inr: 276 },
  };
  const result = quoteMeal(a, strict, "session", 10);
  expect(result.options[0]).toMatchObject({
    total_inr: 276,
    eta_minutes: 31,
    changes: [],
  });
  expect(result.reason_codes).toEqual([]);
  for (const objective of [
    "cheapest",
    "fastest",
    "balanced",
    "rating",
  ] as const) {
    const request = { ...meal, objective, limits: {} };
    const comparison = quoteMeal(a, request, "session", 10);
    expect(comparison).toEqual(quoteMeal(a, request, "session", 10));
    expect(comparison.options).toHaveLength(3);
    expect(new Set(comparison.options.map((o) => o.restaurant_id)).size).toBe(
      3,
    );
    for (const option of comparison.options) {
      expect(
        option.lines.every((d) => d.restaurant_id === option.restaurant_id),
      ).toBe(true);
      expect(option.lines.map((d) => d.quantity)).toEqual([2, 1]);
    }
  }
  const late = quoteMeal(a, meal, "session", 10);
  expect(late.reason_codes).toEqual(["eta"]);
  expect(late.options[0].changes).toEqual([
    { field: "max_eta_minutes", from: 30, to: 31 },
  ]);
});

test("a changed profile blocks a previously valid offer on another server", async () => {
  const { token, state } = await guest();
  const before = (await options(token)).options[0];
  const changed = await fetch(base(1) + "/api/profile", {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ ...defaults, allergens: ["dairy"] }),
  });
  expect(changed.status).toBe(200);
  expect((await post(token, add, accept(before))).status).toBe(409);
  expect((await state()).lines).toEqual({});
});

test("the SDK transport preserves loopback quotas, unavailability and a stalled listener deadline", async () => {
  let status = 429;
  const stub = createServer((_req, res) => {
    if (status) res.writeHead(status).end();
  }).listen(0, "127.0.0.1");
  await once(stub, "listening");
  try {
    const run = () =>
      playground(
        { action: "list", args: {} },
        (stub.address() as AddressInfo).port,
        "test",
      );
    await expect(run()).rejects.toBeInstanceOf(PlaygroundLimit);
    status = 503;
    await expect(run()).rejects.toBeInstanceOf(Unavailable);
    status = 0;
    await expect(run()).rejects.toBeInstanceOf(Deadline);
  } finally {
    stub.closeAllConnections();
    stub.close();
  }
}, 10000);
