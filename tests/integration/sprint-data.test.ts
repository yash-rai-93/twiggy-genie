import { execFile } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";
import { expect, test } from "vitest";
import { createApp } from "../../apps/server/app.ts";
import { Store } from "../../apps/server/store.ts";
import { execute, view } from "../../packages/commerce/index.ts";
import { fixture, profile } from "../../packages/contracts/index.ts";

test("catalogue installation survives retries and interruption with asserts disabled", async () => {
  const { stderr } = await promisify(execFile)(
    "python3",
    ["-OB", "tests/catalogue_batch.py"],
    { timeout: 45000 },
  );
  expect(stderr).toMatch(/\bOK\b/);
}, 50000);

async function account() {
  const store = new Store();
  const { token } = await store.fresh(profile.parse(fixture), "eval");
  const { uid } = (await store.authenticate(token))!;
  return { store, uid };
}

test("a thrown callback rolls back the order, cart and confirmation together", async () => {
  const { store, uid } = await account();
  const confirmation_id = await store.run(
    uid,
    (a) => {
      execute(a, "add_to_cart", { dish_id: "D0001" });
      execute(a, "preview_order", {});
      return a.pending!.confirmation_id;
    },
    true,
  );
  const snapshot = () =>
    store.run(
      uid,
      (a) => ({ cart: view(a), orders: a.orders, pending: a.pending }),
      false,
      "recent",
    );
  const before = await snapshot();
  await expect(
    store.run(
      uid,
      (a) => {
        execute(a, "place_order", { confirmation_id });
        throw new Error("stop before commit");
      },
      true,
    ),
  ).rejects.toThrow("stop before commit");
  expect(await snapshot()).toEqual(before);
  await store.run(
    uid,
    (a) => execute(a, "place_order", { confirmation_id }),
    true,
  );
  const after = await snapshot();
  expect(after.orders).toHaveLength(1);
  expect(after.cart.items).toHaveLength(0);
  expect(after.pending).toBeUndefined();
}, 30000);

test("concurrent versioned edits leave one committed line and one stale result", async () => {
  const { store, uid } = await account();
  const edit = () =>
    store.run(
      uid,
      (a) =>
        execute(a, "add_to_cart", { dish_id: "D0001", expected_version: 0 }),
      true,
    );
  const outcomes = await Promise.allSettled([edit(), edit()]);
  expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
  const failure = outcomes.find((o) => o.status === "rejected");
  expect(failure?.reason.message).toMatch(/Cart changed/);
  expect(await store.run(uid, view)).toMatchObject({
    version: 1,
    items: [{ id: "D0001", quantity: 1 }],
  });
}, 30000);

test("cross-origin requests and guest rate overflow stop before issuing sessions", async () => {
  const store = new Store();
  let issued = 0;
  // Count accepted handlers without creating real guest documents.
  store.fresh = async () => ({ token: String(++issued) });
  const server = createApp(store).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("missing local address");
    const url = "http://127.0.0.1:" + addr.port + "/api/auth/guest";
    const bad = await fetch(url, {
      method: "POST",
      headers: { origin: "https://untrusted.invalid" },
    });
    expect(bad.status).toBe(403);
    for (let i = 0; i < 30; i++) {
      const r = await fetch(url, { method: "POST" });
      expect(r.status).toBe(200);
      expect(r.headers.get("cache-control")).toBe("no-store");
      await r.text();
    }
    const last = await fetch(url, { method: "POST" });
    expect(last.status).toBe(429);
    expect(last.headers.get("retry-after")).toBeTruthy();
    expect(issued).toBe(30);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}, 15000);

test("installed catalogue, CSV mirrors and aggregate release profile agree", async () => {
  const { stdout } = await promisify(execFile)("python3", [
    "-OB",
    "scripts/catalogue_profile.py",
  ]);
  const { readFileSync } = await import("node:fs");
  expect(JSON.parse(stdout)).toEqual(
    JSON.parse(readFileSync("benchmarks/catalogue-v1.json", "utf8")),
  );
});
