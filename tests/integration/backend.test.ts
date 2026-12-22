import { test, expect, vi } from "vitest";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { getFirestore } from "firebase-admin/firestore";
import { createApp } from "../../apps/server/app.ts";
import { manageServer } from "../../apps/server/lifecycle.ts";
import { Store } from "../../apps/server/store.ts";
import { fixture, profile } from "../../packages/contracts/index.ts";
import { genie } from "../../packages/agent/index.ts";

test("reject invalid envelopes before streaming and redact bodies, tokens, URLs and errors", async () => {
  const store = new Store();
  const { token } = await store.fresh(profile.parse(fixture), "web");
  const app = createApp(store, genie);
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  vi.stubEnv("K_SERVICE", "test");
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("local listen");
    const base = "http://127.0.0.1:" + addr.port;
    const ids = new Set<string>();
    const cases: [string, string, string, number][] = [
      [
        "auth/guest",
        JSON.stringify({ secret: "a".repeat(25000) }),
        "application/json",
        413,
      ],
      ["auth/guest", '{"sensitive":', "application/json", 400],
      ["chat", "sensitive", "text/plain", 415],
      ["chat", "{}", "application/json", 400],
      [
        "chat",
        '{"message":"sensitive","confirmation_id":[]}',
        "application/json",
        400,
      ],
      ["chat", "", "application/json", 400],
    ];
    for (const [path, body, type, status] of cases) {
      const r = await fetch(base + "/api/" + path + "?sensitive", {
        method: "POST",
        headers: {
          "Content-Type": type,
          Authorization: "Bearer " + token,
          "X-Request-ID": "sensitive",
        },
        body,
      });
      expect(r.status).toBe(status);
      expect(r.headers.get("cache-control")).toBe("no-store");
      const id = r.headers.get("x-request-id")!;
      expect(id).toMatch(/^[\da-f-]{36}$/);
      ids.add(id);
      expect((await r.json()).error).not.toContain("sensitive");
    }
    expect(ids.size).toBe(cases.length);
    const write = vi
      .spyOn(store, "fresh")
      .mockRejectedValue(Object.assign(Error("sensitive"), { code: 4 }));
    const failed = await fetch(base + "/api/auth/guest", { method: "POST" });
    expect(failed.status).toBe(504);
    expect(write).toHaveBeenCalledTimes(1);
    expect(await failed.text()).not.toContain("sensitive");
    const logs = JSON.stringify(log.mock.calls);
    expect(logs).toContain("duration_ms");
    expect(logs).not.toContain(token);
    expect(logs).not.toContain("sensitive");
  } finally {
    vi.unstubAllEnvs();
    log.mockRestore();
    server.closeAllConnections();
    server.close();
    app.locals.redis?.close();
  }
}, 15000);

test("two creates of one identity commit just one account and initial session", async () => {
  const store = new Store(),
    uid = randomUUID();
  const create = () => store.fresh(profile.parse(fixture), "eval", uid);
  const outcomes = await Promise.allSettled([create(), create()]);
  const winners = outcomes.filter((x) => x.status === "fulfilled");
  expect(winners.length).toBe(1);
  const token = winners[0].value.token;
  expect((await store.authenticate(token))?.uid).toBe(uid);
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    const db = getFirestore();
    const sessions = db.collection("tokens").where("uid", "==", uid);
    const first = await sessions.get();
    expect(first.size).toBe(1);
    expect(first.docs[0].id).not.toBe(token);
    await first.docs[0].ref.update({ expires: new Date(0) });
    expect(await store.authenticate(token)).toBeUndefined();
    await store.revoke(token);
    expect((await sessions.get()).empty).toBe(true);
    expect((await db.doc("users/" + uid).get()).exists).toBe(true);
  }
}, 15000);

test("shutdown stops admission, drains active streams and closes resources once", async () => {
  const server = createServer((_, res) => res.write("open")).listen(
    0,
    "127.0.0.1",
  );
  await once(server, "listening");
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error("local listen");
  const cleanup = vi.fn();
  const stop = manageServer(server, cleanup, 80);
  const url = "http://127.0.0.1:" + addr.port;
  const response = await fetch(url);
  const closed = once(server, "close");
  stop();
  stop();
  expect(server.listening).toBe(false);
  expect(cleanup).not.toHaveBeenCalled();
  await expect(response.text()).rejects.toThrow();
  await closed;
  expect(cleanup).toHaveBeenCalledTimes(1);
});
