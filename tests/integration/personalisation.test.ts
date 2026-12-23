import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createApp, type Agent } from "../../apps/server/app.ts";
import { Store } from "../../apps/server/store.ts";
import { places } from "../../packages/catalogue/index.ts";
import { fixture } from "../../packages/contracts/index.ts";
import {
  cuisines,
  personalisationPatch,
} from "../../packages/contracts/personalisation.ts";
import { connect } from "../../packages/mcp-server/index.ts";

const store = new Store();
const agent = vi.fn<Agent>(async () => ({
  reply: { text: "OK", kind: "ask" },
  state: { last: "rice" },
}));
const server = createApp(store, agent).listen(0, "127.0.0.1");
let url: string;
beforeAll(async () => {
  if (!server.listening) await once(server, "listening");
  url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
const endpoint = "personalisation";
const initial = { version: 0, onboarding: "pending", favourite_cuisines: [] };
function request(token: string, path = endpoint, body?: object) {
  return fetch(url + "/api/" + path, {
    method: body
      ? path === endpoint
        ? "PATCH"
        : path === "profile"
          ? "PUT"
          : "POST"
      : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
  });
}
async function ok(token: string, path = endpoint, body?: object) {
  const response = await request(token, path, body);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return response.json();
}
async function signup() {
  const credentials = {
    email: randomUUID() + "@example.com",
    password: randomUUID(),
  };
  const { token } = await ok("", "auth/signup", {
    ...credentials,
    profile: fixture,
  });
  const { uid } = (await store.authenticate(token))!;
  return { token, credentials, uid };
}

test("only authenticated registered web sessions can read or edit their own details", async () => {
  const { token } = await signup();
  expect(await ok(token, "state")).toHaveProperty("registered", true);
  const guest = await ok("", "auth/guest", {
    registered: true,
    personalisation: initial,
  });
  const evaluation = await ok("", "eval/token", fixture);
  const mcp = await ok(token, "token", {});
  for (const session of [guest, evaluation, mcp]) {
    for (const body of [
      undefined,
      { expected_version: 0, display_name: "Sample" },
    ])
      expect((await request(session.token, endpoint, body)).status).toBe(403);
  }
  for (const session of [guest, evaluation])
    expect(await ok(session.token, "state")).not.toHaveProperty("registered");
  expect(await ok(token)).toEqual(initial);
  await request(token, "auth/logout", {});
  expect((await request(token)).status).toBe(401);
}, 20000);

test("catalogue, exact calendar dates and closed patch shapes", () => {
  expect(new Set(cuisines)).toEqual(new Set(places.map((p) => p.cuisine)));
  for (const patch of [
    {},
    { uid: "another" },
    { onboarding: "pending" },
    { spice: "hot" },
    { birthday: { month: 2, day: 30 } },
    { birthday: { month: 4, day: 31 } },
    { birthday: { month: 2, day: 29, year: 2000 } },
    { favourite_cuisines: ["Chinese", "Chinese"] },
    { favourite_cuisines: ["unknown"] },
    { display_name: " " },
    { display_name: "a".repeat(51) },
    { display_name: "bad\nname" },
    { display_name: "bad\u202ename" },
  ])
    expect(
      personalisationPatch.safeParse({ expected_version: 0, ...patch }).success,
    ).toBe(false);
});

test("legacy sign-in adds an invitation without replacing the existing ordering profile", async () => {
  const { token, uid, credentials } = await signup();
  await store.run(
    uid,
    (a) => {
      delete a.personalisation;
      a.conversation = { last: "rice" };
    },
    true,
  );
  expect((await request(token)).status).toBe(403);
  const { token: again } = await ok("", "auth/login", {
    ...credentials,
    profile: { ...fixture, city: "Delhi" },
  });
  expect(await ok(again)).toEqual(initial);
  expect((await ok(again, "state")).profile).toEqual(fixture);
  expect(await store.run(uid, (a) => a.conversation)).toEqual({ last: "rice" });
  const skip = await ok(again, endpoint, {
    expected_version: 0,
    onboarding: "dismissed",
  });
  expect(skip).toEqual({ ...initial, version: 1, onboarding: "dismissed" });
  const { token: later } = await ok("", "auth/login", credentials);
  expect(await ok(later)).toEqual(skip);
}, 20000);

test("concurrent edits conflict, removal persists across logins and other accounts remain private", async () => {
  const { token, credentials } = await signup();
  const fields = {
    display_name: "  आशा  ",
    birthday: { month: 2, day: 29 },
    spice: "medium",
    favourite_cuisines: ["Biryani"],
    onboarding: "completed",
  };
  const patch = { ...fields, expected_version: 0 };
  const edits = await Promise.all([
    request(token, endpoint, patch),
    request(token, endpoint, patch),
  ]);
  expect(edits.map((x) => x.status).sort()).toEqual([200, 409]);
  expect(await ok(token)).toEqual({
    ...fields,
    display_name: "आशा",
    version: 1,
  });
  const other = await signup();
  expect(await ok(other.token)).toEqual(initial);
  expect(
    (await request(other.token, endpoint, { ...patch, uid: other.uid })).status,
  ).toBe(400);
  await ok(token, endpoint, {
    expected_version: 1,
    spice: null,
    birthday: null,
    display_name: null,
    favourite_cuisines: [],
  });
  const { token: later } = await ok("", "auth/login", credentials);
  expect(await ok(later)).toEqual({
    ...initial,
    onboarding: "completed",
    version: 2,
  });
}, 20000);

test("personal edits preserve pending consent and stay outside model, MCP and table data", async () => {
  const { token, uid } = await signup();
  const secret = "Private" + randomUUID();
  await ok(token, endpoint, {
    expected_version: 0,
    display_name: secret,
    birthday: { month: 11, day: 30 },
  });
  const chat = await request(token, "chat", { message: "hello" });
  expect(await chat.text()).toContain("event: reply");
  const table = await ok(token, "groups", {
    restaurant_id: "R037",
    name: "Host",
    budget: 500,
  });
  const { invite } = await ok(token, "groups/" + table.id + "/invite", {
    expected_version: table.version,
  });
  const guest = await ok("", "auth/guest", {});
  const shared = await ok(guest.token, "groups/join", {
    name: "Friend",
    invite,
  });
  const ext = await ok(token, "token", {});
  const { client, call } = await connect(url + "/mcp", ext.token);
  try {
    const added = await call("add_to_cart", { dish_id: "D0001" });
    const preview = await call("preview_order", {});
    const state = await ok(token, "state");
    const before = await store.run(uid, (a) => a);
    for (const value of [
      agent.mock.calls.at(-1)?.[0],
      state,
      table,
      shared,
      added,
      preview,
    ])
      expect(JSON.stringify(value)).not.toMatch(
        /personalisation|birthday|display_name|Private/,
      );
    expect(before.conversation).toEqual({ last: "rice" });
    expect(before.pending).toBeDefined();
    await ok(token, endpoint, { expected_version: 1, spice: "mild" });
    await ok(token, endpoint, {
      expected_version: 2,
      onboarding: "completed",
      ordering: {
        confirm_reset: true,
        expected_cart_version: state.cart.version,
        profile: { ...fixture, allergens: ["peanuts", "peanut"] },
      },
    });
    const after = await store.run(uid, (a) => a);
    expect(after).toEqual({ ...before, personalisation: await ok(token) });
    const result = await call("place_order", {
      confirmation_id: preview.confirmation_id,
    });
    expect(result.order?.order_id).toBeTruthy();
    expect(JSON.stringify(result)).not.toContain(secret);
  } finally {
    await client.close();
  }
}, 20000);

test("ordering reset requires confirmation, a fresh cart and an idle chat, or nothing changes", async () => {
  const { token, uid } = await signup();
  const { client, call } = await connect(url + "/mcp", token);
  try {
    await call("add_to_cart", { dish_id: "D0001" });
    const preview = await call("preview_order", {});
    const state = await ok(token, "state");
    const ordering = {
      profile: { ...fixture, diet: "jain" },
      expected_cart_version: state.cart.version,
      confirm_reset: true,
    };
    // A stale legacy editor cannot bypass confirmation or reset the cart by re-saving defaults.
    expect((await request(token, "profile", fixture)).status).toBe(200);
    expect((await request(token, "profile", ordering.profile)).status).toBe(
      409,
    );
    const patch = { expected_version: 0, onboarding: "completed", ordering };
    for (const [change, status] of [
      [{ confirm_reset: false }, 400],
      [{ confirm_reset: undefined }, 400],
      [{ expected_cart_version: 0 }, 409],
      [{ profile: { ...fixture, allergens: ["invalid"] } }, 400],
    ] as const) {
      const response = await request(token, endpoint, {
        ...patch,
        ordering: { ...ordering, ...change },
      });
      expect(response.status).toBe(status);
    }
    await store.run(
      uid,
      (a) => {
        a.chatLock = { id: "in-progress", until: Date.now() + 60000 };
        a.conversation = { last: "rice" };
      },
      true,
    );
    expect((await request(token, endpoint, patch)).status).toBe(400);
    expect(await ok(token)).toEqual(initial);
    expect(await ok(token, "state")).toEqual(state);
    await store.run(
      uid,
      (a) => {
        delete a.chatLock;
      },
      true,
    );
    await ok(token, endpoint, patch);
    const updated = await store.run(uid, (a) => a);
    expect(updated.profile).toEqual(ordering.profile);
    expect(updated.profileVersion).toBe(1);
    expect(updated.lines).toEqual({});
    expect(updated.pending).toBeUndefined();
    expect(updated.conversation).toBeUndefined();
    expect(updated.personalisation?.onboarding).toBe("completed");
    await expect(
      call("place_order", { confirmation_id: preview.confirmation_id }),
    ).rejects.toThrow();
  } finally {
    await client.close();
  }
}, 20000);
