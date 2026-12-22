import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createApp } from "../../apps/server/app.ts";
import { Store } from "../../apps/server/store.ts";
import { execute } from "../../packages/commerce/index.ts";
import {
  fixture,
  profile,
  order,
  type Order,
} from "../../packages/contracts/index.ts";

const store = new Store();
const server = createApp(store).listen(0, "127.0.0.1");
let url: string;
beforeAll(async () => {
  if (!server.listening) await once(server, "listening");
  url = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/";
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const get = (token: string, path = "orders") =>
  fetch(url + path, {
    headers: token ? { authorization: "Bearer " + token } : {},
  });
async function page(token: string, query = "") {
  const res = await get(token, "orders" + query);
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  const body = await res.json();
  return { orders: order.array().parse(body.orders), cursor: body.next_cursor };
}
function seed(uid: string, count: number, time: number) {
  return store.run(
    uid,
    (a) => {
      for (let i = 0; i < count; i++) {
        execute(a, "add_to_cart", { dish_id: "D0001" }, time);
        execute(a, "preview_order", {}, time);
        execute(
          a,
          "place_order",
          { confirmation_id: a.pending!.confirmation_id },
          time,
        );
      }
      return a.orders
        .map((o) => o.order_id)
        .sort()
        .reverse();
    },
    true,
  );
}
const ids = (rows: Order[]) => rows.map((o) => o.order_id);

test("history is stable across timestamp ties and a newer insertion", async () => {
  const { token } = await store.fresh(profile.parse(fixture), "web");
  const { uid } = (await store.authenticate(token))!;
  expect(await page(token)).toEqual({ orders: [], cursor: null });
  const original = await seed(uid, 30, Date.now() - 120000);
  const first = await page(token);
  expect(ids(first.orders)).toEqual(original.slice(0, 10));
  expect(first.orders.every((o) => o.status === "DELIVERED")).toBe(true);
  expect((await (await get(token, "state")).json()).orders).toEqual(
    first.orders,
  );
  const [newId] = await seed(uid, 1, Date.now());
  const sibling = await store.issue(uid, "web");
  const rest = await page(sibling.token, "?limit=20&cursor=" + first.cursor);
  expect(ids(rest.orders)).toEqual(original.slice(10));
  expect(rest.cursor).toBeNull();
  expect(ids((await page(token, "?limit=1")).orders)).toEqual([newId]);
  const other = await store.fresh(profile.parse(fixture), "web");
  expect((await get(other.token, "orders?cursor=" + first.cursor)).status).toBe(
    400,
  );
  const changed = first.cursor.replace(/^\d+/, "1");
  expect((await get(token, "orders?cursor=" + changed)).status).toBe(400);
}, 20000);

test("history rejects invalid parameters and non-web bearers", async () => {
  expect((await get("")).status).toBe(401);
  const { token } = await store.fresh(profile.parse(fixture), "web");
  const { uid } = (await store.authenticate(token))!;
  for (const scope of ["mcp", "eval"] as const)
    expect((await get((await store.issue(uid, scope)).token)).status).toBe(403);
  for (const query of [
    "limit=0",
    "limit=21",
    "limit=-1",
    "limit=1.5",
    "limit=1&limit=2",
    "cursor=",
    "cursor=invalid",
    "uid=other",
  ])
    expect((await get(token, "orders?" + query)).status).toBe(400);
}, 15000);

test("history enforces its own account window across sessions", async () => {
  const { token } = await store.fresh(profile.parse(fixture), "web");
  const { uid } = (await store.authenticate(token))!;
  const sibling = await store.issue(uid, "web");
  for (let i = 0; i < 60; i++)
    expect((await get(token, "orders?limit=0")).status).toBe(400);
  const blocked = await get(sibling.token);
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get("retry-after")).toBeTruthy();
  expect((await get(token, "state")).status).toBe(200);
}, 30000);
