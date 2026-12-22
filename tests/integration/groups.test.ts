import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createApp, type Agent } from "../../apps/server/app.ts";
import { Store } from "../../apps/server/store.ts";
import { weatherReader } from "../../apps/server/suggestions.ts";
import {
  groupSnapshot,
  suggestions,
  type GroupSnapshot,
} from "../../packages/contracts/groups.ts";
import { profile } from "../../packages/contracts/index.ts";
import { items } from "../../packages/catalogue/index.ts";
import { execute } from "../../packages/commerce/index.ts";

const store = new Store();
const other = process.env.FIRESTORE_EMULATOR_HOST ? new Store() : store;
const source = vi.fn(async () => ({
  condition: "rain",
  observed_at: Date.now(),
}));
const agent: Agent = async ({ message, call }) => {
  if (message === "cancel") await call("cancel_order", { order_id: "fake" });
  else await call("place_order", { confirmation_id: "fake" });
  throw Error("Unexpected tool permission");
};
const servers = [store, other].map((s) =>
  createApp(s, agent, undefined, source).listen(0, "127.0.0.1"),
);
beforeAll(async () => {
  await Promise.all(
    servers.map((s) => (s.listening ? undefined : once(s, "listening"))),
  );
});
afterAll(() => {
  for (const s of servers) {
    s.closeAllConnections();
    s.close();
  }
});
async function guest(data: object = {}, scope: "web" | "eval" = "web") {
  const { token } = await store.fresh(
    profile.parse({
      city: "Bengaluru",
      diet: "veg",
      budget: 500,
      address: "private location",
      ...data,
    }),
    scope,
  );
  return token;
}
function http(
  token: string,
  path: string,
  body?: object,
  replica = 0,
  method = body ? "POST" : "GET",
) {
  const port = (servers[replica].address() as AddressInfo).port;
  return fetch("http://127.0.0.1:" + port + "/api/" + path, {
    method,
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
  });
}
async function json(token: string, path: string, body?: object, replica = 0) {
  const r = await http(token, path, body, replica);
  const data = await r.json();
  expect(r.status, JSON.stringify(data.error)).toBe(200);
  return data;
}
const restaurant_id = "R037";
const dish_id = "D0901";
const puri = "D0905";
const create = async (token: string, budget = 500) =>
  groupSnapshot.parse(
    await json(token, "groups", { name: "Host", restaurant_id, budget }),
  );
const path = (g: GroupSnapshot) => "groups/" + g.id;
const refresh = async (token: string, g: GroupSnapshot) =>
  groupSnapshot.parse(await json(token, path(g)));
const act = async (
  token: string,
  g: GroupSnapshot,
  action: string,
  extra: object = {},
) =>
  groupSnapshot.parse(
    await json(token, path(g) + "/actions", {
      action,
      expected_version: g.version,
      ...extra,
    }),
  );
const invite = async (token: string, g: GroupSnapshot) =>
  json(token, path(g) + "/invite", { expected_version: g.version });
const join = async (token: string, invite: string) =>
  groupSnapshot.parse(
    await json(token, "groups/join", { invite, name: "Friend" }, 1),
  );
const approve = (g: GroupSnapshot) => ({
  action: "approve",
  expected_version: g.version,
  confirmation_id: g.preview!.confirmation_id,
});

test("two servers share a ₹442 receipt, reject ₹612 and commit exactly one separate host order", async () => {
  const host = await guest(),
    friend = await guest(),
    otherUser = await guest();
  const { uid } = (await store.authenticate(host))!;
  await store.run(
    uid,
    (a) => {
      execute(a, "add_to_cart", { dish_id, quantity: 2 });
      execute(a, "preview_order", {});
    },
    true,
  );
  const before = await store.run(uid, (a) => a);
  const copy = {
    expected_version: before.version,
    items: [{ dish_id, quantity: 2 }],
  };
  const input = { restaurant_id, budget: 500, copy, name: "Host" };
  expect(
    (
      await http(host, "groups", {
        ...input,
        copy: { ...copy, expected_version: 0 },
      })
    ).status,
  ).toBe(409);
  let g = groupSnapshot.parse(await json(host, "groups", input));
  expect(g.total).toBe(272);
  const link = await invite(host, g);
  g = await join(friend, link.invite);
  expect(
    (
      await http(otherUser, "groups/join", {
        invite: link.invite,
        name: "Extra",
      })
    ).status,
  ).toBe(404);
  expect((await http(otherUser, path(g))).status).toBe(404);
  const pool = suggestions.parse(
    await json(friend, "suggestions", { group_id: g.id }),
  );
  expect(pool.remaining).toBe(228);
  expect(
    pool.offers.every((d) => d.restaurant_id === restaurant_id && d.eligible),
  ).toBe(true);
  expect(pool.offers.some((d) => d.id === puri && d.price === 170)).toBe(true);
  g = await act(friend, g, "set", { dish_id: puri, quantity: 1 });
  expect(g.total).toBe(442);
  const actions = path(g) + "/actions";
  expect(
    (
      await http(friend, actions, {
        action: "set",
        dish_id: puri,
        quantity: 2,
        expected_version: g.version,
      })
    ).status,
  ).toBe(400);
  expect((await refresh(host, g)).total).toBe(442);
  expect(
    (
      await http(friend, actions, {
        action: "lock",
        expected_version: g.version,
      })
    ).status,
  ).toBe(403);
  expect(
    (await http(host, actions, { action: "lock", expected_version: g.version }))
      .status,
  ).toBe(400);
  g = await act(friend, g, "ready", { ready: true });
  g = await act(host, g, "lock");
  g = await act(host, g, "preview");
  expect(g.preview?.address).toBe("private location");
  const participant = await json(friend, path(g));
  expect(JSON.stringify(participant)).not.toMatch(
    /address|private location|confirmation_id|uid|pending|profile|order_id/,
  );
  expect((await http(friend, actions, approve(g))).status).toBe(403);
  const results = await Promise.all(
    [0, 1].map((replica) => json(host, actions, approve(g), replica)),
  );
  expect(results.map((x) => x.phase)).toEqual(["placed", "placed"]);
  expect((await refresh(friend, g)).status).toBe("PLACED");
  const orders = (await json(host, "orders")).orders;
  expect(orders).toHaveLength(1);
  expect(orders[0].total).toBe(442);
  expect((await json(friend, "orders")).orders).toEqual([]);
  expect(await store.run(uid, (a) => a)).toEqual(before);
  await store.run(
    uid,
    (a) => {
      execute(
        a,
        "cancel_order",
        { order_id: orders[0].order_id },
        orders[0].placed_at + 1,
      );
    },
    true,
    { id: orders[0].order_id },
  );
  expect((await refresh(friend, g)).status).toBe("CANCELLED");
}, 30000);

test("scoped edits, fresh snapshots, invitation rotation and revocation", async () => {
  const host = await guest(),
    friend = await guest();
  const first = await invite(host, await create(host));
  const second = await invite(host, first.group);
  expect(
    (await http(friend, "groups/join", { invite: first.invite, name: "Guest" }))
      .status,
  ).toBe(404);
  let g = await join(friend, second.invite);
  const action = {
    action: "set",
    dish_id,
    quantity: 1,
    expected_version: g.version,
  };
  const races = await Promise.all([
    http(host, path(g) + "/actions", action),
    http(friend, path(g) + "/actions", action, 1),
  ]);
  expect(races.map((r) => r.status).sort()).toEqual([200, 409]);
  g = await refresh(host, g);
  g = await act(host, g, "set", { dish_id, quantity: 1 });
  g = await act(friend, g, "set", { dish_id, quantity: 2 });
  expect(g.members.map((m) => m.subtotal)).toEqual([136, 272]);
  const events = await http(friend, path(g) + "/events", undefined, 1);
  const reader = events.body!.getReader();
  const event = new TextDecoder().decode((await reader.read()).value);
  expect(event).toContain("event: snapshot");
  expect(event).toContain('"total":408');
  const removed = await act(host, g, "remove", { member_id: g.me });
  expect(removed.total).toBe(136);
  expect((await http(friend, path(g) + "/events")).status).toBe(404);
  expect(new TextDecoder().decode((await reader.read()).value)).toContain(
    "event: failure",
  );
  await reader.cancel();
}, 20000);

test("locked receipts require a current profile and fresh approvals above ₹2000", async () => {
  const host = await guest({ budget: 5000 });
  let g = await create(host, 5000);
  g = await act(host, g, "set", { dish_id, quantity: 16 });
  g = await act(host, g, "lock");
  g = await act(host, g, "preview");
  const old = approve(g);
  g = await act(host, g, "reopen");
  expect(g.preview).toBeUndefined();
  expect((await http(host, path(g) + "/actions", old)).status).toBe(409);
  g = await act(host, g, "lock");
  g = await act(host, g, "preview");
  expect(g.preview?.requires_second_confirmation).toBe(true);
  const first = approve(g);
  const actions = path(g) + "/actions";
  g = groupSnapshot.parse(await json(host, actions, first));
  expect(g.preview?.confirmation_id).not.toBe(first.confirmation_id);
  expect((await json(host, actions, first)).preview).toEqual(g.preview);
  expect((await json(host, "orders")).orders).toHaveLength(0);
  expect(
    (
      await http(
        host,
        "profile",
        { city: "Bengaluru", diet: "veg", budget: 5000, allergens: ["dairy"] },
        0,
        "PUT",
      )
    ).status,
  ).toBe(200);
  expect((await http(host, actions, approve(g))).status).toBe(400);
  expect((await json(host, "orders")).orders).toHaveLength(0);
}, 15000);
