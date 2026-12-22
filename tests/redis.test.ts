import { createClient } from "@redis/client";
import { afterAll, beforeAll, expect, test } from "vitest";
import { once } from "node:events";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { redisFromEnv, type RedisLayer } from "../packages/redis/index.ts";
import { Store } from "../apps/server/store.ts";
import { createApp } from "../apps/server/app.ts";
import { connect } from "../packages/mcp-server/index.ts";
import { fixture } from "../packages/contracts/index.ts";
import type { AddressInfo } from "node:net";
import type { Options } from "express-rate-limit";

// Own a disposable Redis process. Never connect to a configured service.
const host = "127.0.0.1",
  password = randomBytes(24).toString("hex");
let child: ChildProcess, port: number;
const options = () => ({
  REDIS_HOST: host,
  REDIS_PORT: String(port),
  REDIS_PASSWORD: password,
});
const dir = mkdtempSync(join(tmpdir(), "twiggy-redis-"));
const ca = join(dir, "cert.pem"),
  key = join(dir, "key.pem");
const layers: RedisLayer[] = [];
function layer(env: NodeJS.ProcessEnv = options()) {
  const l = redisFromEnv(env)!;
  layers.push(l);
  return l;
}
async function start(tls = false) {
  const config = [
    "bind 127.0.0.1",
    'save ""',
    "appendonly no",
    "dir " + dir,
    "requirepass " + password,
    "port " + (tls ? 0 : port),
    ...(tls
      ? [
          "tls-port " + port,
          "tls-cert-file " + ca,
          "tls-key-file " + key,
          "tls-ca-cert-file " + ca,
          "tls-auth-clients no",
        ]
      : []),
  ];
  child = spawn("redis-server", ["-"], { stdio: ["pipe", "pipe", "ignore"] });
  const ready = new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", () => reject(Error("Redis failed to start")));
    child.stdout!.on("data", (b) => {
      if (String(b).includes("Ready to accept connections")) resolve();
    });
  });
  child.stdin!.end(config.join("\n") + "\n");
  await ready;
}
async function stop() {
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const done = once(child, "exit");
    child.kill("SIGTERM");
    await done;
  }
}
let inspect: ReturnType<typeof createClient>;
beforeAll(async () => {
  if (
    process.env.FIRESTORE_EMULATOR_HOST ||
    process.env.STORE === "firestore" ||
    process.env.K_SERVICE
  )
    throw Error("Local memory only");
  const server = createServer().listen(0, host);
  await once(server, "listening");
  port = (server.address() as AddressInfo).port;
  await new Promise<void>((ok) => server.close(() => ok()));
  await start();
  inspect = createClient({
    socket: { host, port, reconnectStrategy: false },
    password,
  });
  inspect.on("error", () => {});
  await inspect.connect();
}, 15000);
afterAll(async () => {
  for (const l of layers) l.close();
  if (inspect?.isOpen) inspect.destroy();
  await stop();
  rmSync(dir, { recursive: true, force: true });
});

test("disabled by default, refuses missing AUTH or insecure hosted configuration", () => {
  expect(redisFromEnv({})).toBeUndefined();
  expect(() => redisFromEnv({ REDIS_HOST: host })).toThrow(/AUTH/);
  expect(() => redisFromEnv({ ...options(), NODE_ENV: "production" })).toThrow(
    /CA/,
  );
  expect(() => redisFromEnv({ ...options(), REDIS_HOST: "10.2.1.1" })).toThrow(
    /CA/,
  );
  expect(() => redisFromEnv({ ...options(), REDIS_PORT: "0" })).toThrow(/port/);
});

test("two app replicas share the guest quota and preserve separate endpoint windows", async () => {
  const replicas = [layer(), layer()];
  const servers = replicas.map((l) =>
    createApp(new Store(), undefined, l).listen(0, host),
  );
  try {
    await Promise.all(servers.map((s) => once(s, "listening")));
    const request = async (i: number, path = "auth/guest") => {
      const url =
        "http://" + host + ":" + (servers[i % 2].address() as AddressInfo).port;
      const r = await fetch(url + "/api/" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(path === "eval/token" ? fixture : {}),
      });
      await r.text();
      return r;
    };
    const replies = await Promise.all(
      Array.from({ length: 40 }, (_, i) => request(i)),
    );
    expect(replies.filter((r) => r.status === 200)).toHaveLength(30);
    const blocked = replies.filter((r) => r.status === 429);
    expect(blocked).toHaveLength(10);
    expect(blocked.every((r) => Number(r.headers.get("retry-after")) > 0)).toBe(
      true,
    );
    expect((await request(1, "eval/token")).status).toBe(200);
    expect(
      replicas.every((l) => l.stats.limit_shared > 0 && !l.stats.limit_local),
    ).toBe(true);
    const keys = await inspect.keys("twiggy:v1:limit:guest:*");
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toContain(host);
    expect(await inspect.get(keys[0])).toBe("40");
    expect(await inspect.pTTL(keys[0])).toBeGreaterThan(0);
  } finally {
    for (const s of servers) {
      s.closeAllConnections();
      s.close();
    }
  }
}, 15000);

test("counter expires from the first increment and matches concurrent increments", async () => {
  const counters = [layer(), layer()].map((l) => l.limiter("short"));
  counters.forEach((s) => s.init!({ windowMs: 500 } as Options));
  const results = await Promise.all(
    Array.from({ length: 40 }, (_, i) => counters[i % 2].increment("ip")),
  );
  expect(results.map((x) => x.totalHits).sort((a, b) => a - b)).toEqual(
    Array.from({ length: 40 }, (_, i) => i + 1),
  );
  await delay(560);
  expect((await counters[1].increment("ip")).totalHits).toBe(1);
});

test("cold menu coalesces and shares only public membership, then repairs damaged and expired values", async () => {
  const a = layer(),
    b = layer();
  const menus = await Promise.all(
    Array.from({ length: 20 }, () => a.menu("R001")),
  );
  expect(a.stats.menu_coalesced).toBe(19);
  expect(a.stats.menu_miss).toBe(1);
  expect((await b.menu("R001")).dishIds).toHaveLength(25);
  expect(b.stats.menu_hit).toBe(1);
  const [id] = await inspect.keys("twiggy:v1:menu:*:R001");
  expect(await inspect.ttl(id)).toBeGreaterThanOrEqual(298);
  expect(await inspect.ttl(id)).toBeLessThanOrEqual(360);
  const value = JSON.parse((await inspect.get(id))!);
  expect(Object.keys(value).sort()).toEqual(["dishIds", "restaurant"]);
  expect(value.restaurant).not.toHaveProperty("description");
  await inspect.set(id, JSON.stringify({ ...value, dishIds: ["D9999"] }));
  expect(await b.menu("R001")).toEqual(menus[0]);
  expect(b.stats.menu_invalid).toBe(1);
  await inspect.pExpire(id, 25);
  await delay(60);
  expect(await b.menu("R001")).toEqual(menus[0]);
  expect(b.stats.menu_miss).toBe(1);
  expect(() => a.menu("R999")).toThrow();
  expect(await inspect.keys("twiggy:v1:menu:*:R999")).toHaveLength(0);
});

test("MCP cache hits recalculate eligibility and ETA for each user", async () => {
  const r = layer();
  const server = createApp(new Store(), undefined, r).listen(0, host);
  await once(server, "listening");
  const base = "http://" + host + ":" + (server.address() as AddressInfo).port;
  async function read(budget: number, lat: number) {
    const { token } = await (
      await fetch(base + "/api/eval/token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...fixture, budget, lat, lng: 77.6 }),
      })
    ).json();
    const { client, call } = await connect(base + "/mcp", token);
    try {
      return await call("get_menu", { restaurant_id: "R001" });
    } finally {
      await client.close();
    }
  }
  try {
    const ready = await fetch(base + "/api/readiness");
    expect(await ready.json()).toEqual({ redis: "ready" });
    const a = await read(500, 12.97),
      b = await read(1, 13.7);
    expect(a.dishes.some((d) => d.eligible)).toBe(true);
    expect(b.dishes.every((d) => !d.eligible)).toBe(true);
    expect(a.dishes[0].eta_minutes).not.toBe(b.dishes[0].eta_minutes);
    expect(r.stats.menu_hit).toBeGreaterThan(0);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}, 15000);

test("an outage keeps a warm local limit and uncached menus, then reconnects", async () => {
  const r = layer();
  const store = r.limiter("outage");
  store.init!({ windowMs: 60000 } as Options);
  expect((await store.increment("client")).totalHits).toBe(1);
  inspect.destroy();
  await stop();
  expect((await store.increment("client")).totalHits).toBe(2);
  expect(r.stats.limit_local).toBe(1);
  expect(await r.probe()).toBe(false);
  expect((await r.menu("R001")).dishIds.length).toBe(25);
  expect(r.stats.menu_local).toBe(1);
  await start();
  await delay(500);
  await store.increment("client");
  expect(r.stats.limit_shared).toBe(2);
}, 10000);

test("local Redis with TLS and AUTH verifies the server certificate", async () => {
  await stop();
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=IP:127.0.0.1",
      "-keyout",
      key,
      "-out",
      ca,
    ],
    { stdio: "ignore" },
  );
  await start(true);
  const secure = {
    ...options(),
    REDIS_CA: readFileSync(ca, "utf8"),
    NODE_ENV: "production",
  };
  const r = layer(secure);
  await r.menu("R001");
  await r.menu("R001");
  expect(r.stats.menu_hit).toBe(1);
  const bad = layer({ ...secure, REDIS_PASSWORD: "incorrect" });
  await bad.menu("R001");
  expect(bad.stats.menu_local).toBe(1);
  const untrusted = layer({ ...secure, REDIS_CA: "not-a-ca" });
  await untrusted.menu("R001");
  expect(untrusted.stats.menu_local).toBe(1);
}, 15000);

test("an unresponsive AUTH peer cannot hold a menu request open", async () => {
  const server = createServer((socket) => socket.resume()).listen(0, host);
  await once(server, "listening");
  const r = layer({
    ...options(),
    REDIS_PORT: String((server.address() as AddressInfo).port),
  });
  try {
    const begin = Date.now();
    expect((await r.menu("R001")).dishIds.length).toBe(25);
    expect(r.stats.menu_local).toBe(1);
    expect(Date.now() - begin).toBeLessThan(3000);
  } finally {
    r.close();
    server.close();
  }
}, 5000);
