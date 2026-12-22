import { createHash, createHmac } from "node:crypto";
import { createClient } from "@redis/client";
import { MemoryStore, type Store } from "express-rate-limit";
import { CommerceError, items, lookup, places } from "../catalogue/index.ts";

const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const namespace = "twiggy:v1";

// Compact public menu. Never store profile-dependent offers or raw descriptions.
function publicMenu(id: string) {
  return {
    restaurant: lookup(id),
    dishIds: items.filter((d) => d.restaurant_id === id).map((d) => d.id),
  };
}
type Menu = ReturnType<typeof publicMenu>;
function catalogueKeys() {
  return {
    catalogueVersion: digest(JSON.stringify([places, items])),
    checksums: new Map(
      places.map((r) => [r.id, digest(JSON.stringify(publicMenu(r.id)))]),
    ),
  };
}
let keys: ReturnType<typeof catalogueKeys> | undefined;
const incrementWindow = [
  "local n = redis.call('INCR', KEYS[1])",
  "local ttl = redis.call('PTTL', KEYS[1])",
  "if ttl < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[1]); ttl = tonumber(ARGV[1]) end",
  "return {n,ttl}",
].join("\n");

export function redisFromEnv(env: NodeJS.ProcessEnv = process.env) {
  if (!env.REDIS_HOST) return undefined;
  const host = env.REDIS_HOST;
  const port = Number(env.REDIS_PORT ?? 6379);
  const ca = env.REDIS_CA;
  const password = env.REDIS_PASSWORD ?? "";
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !password)
    throw Error("Redis requires a valid port and AUTH secret");
  if (
    !ca &&
    (env.K_SERVICE || env.NODE_ENV === "production" || host !== "127.0.0.1")
  )
    throw Error("Redis requires a trusted CA outside local development");
  const { catalogueVersion, checksums } = (keys ??= catalogueKeys());
  const socket = {
    host,
    port,
    connectTimeout: 600,
    reconnectStrategy: false as const,
  };
  const client = createClient({
    password,
    socket: ca
      ? {
          ...socket,
          tls: true,
          ca,
          rejectUnauthorized: true,
          minVersion: "TLSv1.2",
        }
      : socket,
    disableOfflineQueue: true,
    commandsQueueMaxLength: 256,
    commandOptions: { timeout: 200, rejectInFlight: true },
  });
  // Do not log client exceptions, URLs, keys or request data.
  client.on("error", () => {});
  const stats = {
    limit_shared: 0,
    limit_local: 0,
    menu_hit: 0,
    menu_miss: 0,
    menu_invalid: 0,
    menu_local: 0,
    menu_coalesced: 0,
    errors: 0,
  };
  let retryAt = 0,
    failures = 0,
    closed = false,
    connecting: Promise<void> | undefined;
  const pending = new Map<string, Promise<Menu>>();
  const stores: MemoryStore[] = [];
  const report = env.K_SERVICE
    ? setInterval(() => {
        if (Object.values(stats).some(Boolean)) {
          console.info(JSON.stringify({ event: "redis-window", ...stats }));
          for (const k of Object.keys(stats) as (keyof typeof stats)[])
            stats[k] = 0;
        }
      }, 60000).unref()
    : undefined;

  // The TCP connect timeout alone does not bound a stalled AUTH handshake.
  async function connect() {
    const timer = setTimeout(() => {
      if (client.isOpen && !client.isReady) client.destroy();
    }, 800);
    try {
      await client.connect();
      client.unref(); // An idle socket must not keep the local evaluation CLI running.
    } finally {
      clearTimeout(timer);
      connecting = undefined;
    }
  }

  async function run<T>(operation: () => Promise<T>): Promise<T | undefined> {
    if (closed || Date.now() < retryAt) return;
    try {
      if (!client.isReady) {
        connecting ??= connect();
        await connecting;
      }
      const value = await operation();
      failures = 0;
      return value;
    } catch {
      stats.errors++;
      if (Date.now() >= retryAt) {
        retryAt =
          Date.now() +
          Math.min(10000, 250 * 2 ** Math.min(failures++, 6)) +
          Math.floor(Math.random() * 100);
        if (env.K_SERVICE)
          console.warn(JSON.stringify({ event: "redis-fallback" }));
      }
      // No ambiguous INCR retries. New requests probe after the cooldown.
      return;
    }
  }

  function limiter(scope: string): Store {
    const local = new MemoryStore();
    stores.push(local);
    const prefix = namespace + ":limit:" + scope + ":";
    const key = (ip: string) =>
      prefix +
      createHmac("sha256", password)
        .update(prefix + ip)
        .digest("hex");
    return {
      prefix,
      init(options) {
        local.init(options);
      },
      async increment(ip) {
        const id = key(ip);
        // Shadow even healthy requests so an outage does not start an empty window.
        const shadow = await local.increment(id);
        const count = await run(() =>
          client.sendCommand<[number, number]>([
            "EVAL",
            incrementWindow,
            "1",
            id,
            String(local.windowMs),
          ]),
        );
        if (!count) {
          stats.limit_local++;
          return shadow;
        }
        stats.limit_shared++;
        return {
          totalHits: count[0],
          resetTime: new Date(Date.now() + count[1]),
        };
      },
      async resetKey(ip) {
        await local.resetKey(key(ip));
        await run(() => client.del(key(ip)));
      },
      async decrement(ip) {
        await local.decrement(key(ip));
        await run(() =>
          client.eval(
            "if (tonumber(redis.call('GET', KEYS[1])) or 0) > 0 then return redis.call('DECR', KEYS[1]) end return 0",
            { keys: [key(ip)] },
          ),
        );
      },
      shutdown() {
        local.shutdown();
      },
    };
  }

  async function load(id: string, expected: string): Promise<Menu> {
    const key = namespace + ":menu:" + catalogueVersion + ":" + id;
    const cached = await run(() => client.get(key));
    if (typeof cached === "string" && digest(cached) === expected) {
      stats.menu_hit++;
      return JSON.parse(cached) as Menu;
    }
    const menu = publicMenu(id);
    if (cached === undefined) {
      stats.menu_local++;
      return menu;
    }
    if (cached === null) stats.menu_miss++;
    else stats.menu_invalid++;
    const seconds = 300 + Math.floor(Math.random() * 61);
    // Limit competing cold writers to one. An invalid entry can be replaced.
    await run(() =>
      client.set(key, JSON.stringify(menu), {
        expiration: { type: "EX", value: seconds },
        ...(cached === null ? { condition: "NX" as const } : {}),
      }),
    );
    return menu;
  }
  return {
    stats,
    async probe() {
      return (await run(() => client.ping())) === "PONG";
    },
    get degraded() {
      return closed || Date.now() < retryAt;
    },
    limiter,
    menu(id: string) {
      const expected = checksums.get(id);
      if (!expected) throw new CommerceError("Unknown restaurant");
      const inflight = pending.get(id);
      if (inflight) {
        stats.menu_coalesced++;
        return inflight;
      }
      const promise = load(id, expected).finally(() => pending.delete(id));
      pending.set(id, promise);
      return promise;
    },
    close() {
      closed = true;
      clearInterval(report);
      for (const store of stores) store.shutdown();
      if (client.isOpen) client.destroy();
    },
  };
}
export type RedisLayer = NonNullable<ReturnType<typeof redisFromEnv>>;
