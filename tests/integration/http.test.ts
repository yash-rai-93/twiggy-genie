import { beforeAll, afterAll, expect, test } from "vitest";
import type { Server } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createApp } from "../../apps/server/app.ts";
import { connect } from "../../packages/mcp-server/index.ts";
import {
  fixture,
  inputs,
  outputs,
  type Tool,
} from "../../packages/contracts/index.ts";
let server: Server, url: string;
beforeAll(async () => {
  server = createApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
async function post(path: string, body: object, token = "") {
  return fetch(url + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
  });
}
async function actor() {
  const { token } = await (await post("/api/eval/token", fixture)).json();
  return connect(url + "/mcp", token);
}
test("auth required, invalid profiles and unsupported allergies rejected", async () => {
  expect((await post("/mcp", {})).status).toBe(401);
  expect(
    (await post("/api/eval/token", { ...fixture, allergens: ["unknown"] }))
      .status,
  ).toBe(400);
  expect(
    (await post("/api/eval/token", { ...fixture, diet: "invented" })).status,
  ).toBe(400);
});
test("signup, password login, scoped token and logout", async () => {
  const cred = { email: randomUUID() + "@example.com", password: randomUUID() };
  const { token } = await (await post("/api/auth/signup", cred)).json();
  expect(token).toBeTruthy();
  expect((await post("/api/auth/login", cred)).ok).toBe(true);
  expect(
    (await post("/api/auth/login", { ...cred, password: randomUUID() })).ok,
  ).toBe(false);
  const ext = await (await post("/api/token", {}, token)).json();
  expect((await post("/api/token", {}, ext.token)).status).toBe(403);
  await post("/api/auth/logout", {}, token);
  expect((await post("/api/token", {}, token)).status).toBe(401);
}, 20000);
test("Streamable HTTP exposes typed tools and isolates transactions", async () => {
  const a = await actor(),
    b = await actor();
  try {
    const tools = (await a.client.listTools()).tools;
    expect(tools.map((t) => t.name).sort()).toEqual(Object.keys(inputs).sort());
    const options = { target: "draft-2020-12" } as const;
    for (const tool of tools) {
      const name = tool.name as Tool;
      expect(tool.inputSchema).toEqual(
        inputs[name]["~standard"].jsonSchema.input(options),
      );
      expect(tool.outputSchema).toEqual(
        outputs[name]["~standard"].jsonSchema.output(options),
      );
    }
    expect((await b.client.listTools()).tools).toEqual(tools);
    const offers = await a.call("search_restaurants", {
      max_price: 299,
      min_spice: 4,
      max_eta_minutes: 30,
    });
    expect(offers.dishes).toHaveLength(4);
    expect(offers.dishes.find((x) => x.id === "D2114")?.eta_minutes).toBe(19);
    const menu = await a.call("get_menu", { restaurant_id: "R001" });
    expect(menu.dishes).toHaveLength(25);
    await expect(a.call("add_to_cart", { dish_id: "D0002" })).rejects.toThrow(
      /diet/,
    );
    await a.call("add_to_cart", { dish_id: "D0001" });
    expect((await b.call("view_cart", {})).items).toHaveLength(0);
    const p = await a.call("preview_order", {});
    const consent = { confirmation_id: p.confirmation_id };
    await expect(b.call("place_order", consent)).rejects.toThrow();
    const results = await Promise.allSettled([
      a.call("place_order", consent),
      a.call("place_order", consent),
    ]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const order_id = results.find((x) => x.status === "fulfilled")!.value.order!
      .order_id;
    expect((await a.call("track_order", { order_id })).status).toBe("PLACED");
    await expect(b.call("track_order", { order_id })).rejects.toThrow();
    await expect(b.call("cancel_order", { order_id })).rejects.toThrow();
    expect((await a.call("cancel_order", { order_id })).status).toBe(
      "CANCELLED",
    );
  } finally {
    await Promise.all([a.client.close(), b.client.close()]);
  }
}, 30000);

test("personal credentials can revoke only themselves and cannot enter web routes", async () => {
  const web = (await (await post("/api/auth/guest", {})).json()).token;
  const personal = async () =>
    (await (await post("/api/token", {}, web)).json()).token;
  const a = await personal(),
    b = await personal();
  const state = (t: string) =>
    fetch(url + "/api/state", { headers: { authorization: "Bearer " + t } });
  expect((await state(a)).status).toBe(403);
  expect((await post("/api/auth/logout", { token: b }, a)).status).toBe(204);
  expect((await post("/mcp", {}, a)).status).toBe(401);
  expect((await state(web)).status).toBe(200);
  const other = await connect(url + "/mcp", b);
  try {
    expect((await other.call("view_cart", {})).items).toEqual([]);
  } finally {
    await other.client.close();
  }
}, 15000);

test("issuance limits follow the account across sessions without pooling users", async () => {
  const cred = { email: randomUUID() + "@example.com", password: randomUUID() };
  const user = async (path: string) =>
    (await (await post("/api/auth/" + path, cred)).json()).token;
  const tokens = [await user("signup"), await user("login")];
  for (let i = 0; i < 10; i++)
    expect((await post("/api/token", {}, tokens[i % 2])).status).toBe(200);
  const denied = await post("/api/token", {}, tokens[0]);
  expect(denied.status).toBe(429);
  expect(denied.headers.get("retry-after")).toBeTruthy();
  expect((await post("/api/token", {}, await user("guest"))).status).toBe(200);
}, 20000);

test("chat applies a separate account limit after authentication", async () => {
  const a = (await (await post("/api/eval/token", fixture)).json()).token;
  const b = (await (await post("/api/eval/token", fixture)).json()).token;
  // Invalid messages do not invoke a model or mutate the account.
  for (let i = 0; i < 60; i++)
    expect((await post("/api/chat", {}, a)).status).toBe(400);
  expect((await post("/api/chat", {}, a)).status).toBe(429);
  expect((await post("/api/chat", {}, b)).status).toBe(400);
}, 30000);
