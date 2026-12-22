// Local only. The same process runs the HTTP client, Node service and sampler.
import { once } from "node:events";
import assert from "node:assert/strict";
import { createApp } from "../apps/server/app.ts";
import { Store } from "../apps/server/store.ts";
import { genie } from "../packages/agent/index.ts";
import { execute } from "../packages/commerce/index.ts";
import { fixture, profile } from "../packages/contracts/index.ts";

const emulator = process.env.FIRESTORE_EMULATOR_HOST;
if (emulator && !/^(127\.0\.0\.1|localhost):\d+$/.test(emulator))
  throw Error("Expected loopback emulator");
process.env.GOOGLE_CLOUD_PROJECT = "demo-twiggy";
process.env.STORE = emulator ? "firestore" : "memory";
process.env.GENIE_MODEL = "rules";
process.env.GENIE_RANKING = "weighted";
const history = process.argv.includes("--history");
const store = new Store();
const server = createApp(store, genie).listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const data = {
  node: process.version,
  store: emulator ? "emulator" : "memory",
  concurrency: 4,
  metrics: {},
};
async function measure(name, n, fn) {
  const samples = [];
  const start = performance.now(),
    cpu = process.cpuUsage();
  await Promise.all(
    Array.from({ length: 4 }, async (_, lane) => {
      for (let i = lane; i < n; i += 4) {
        const t = performance.now();
        await fn(lane);
        samples.push(performance.now() - t);
      }
    }),
  );
  const elapsed = performance.now() - start;
  const used = process.cpuUsage(cpu);
  samples.sort((a, b) => a - b);
  const p = (q) => Number(samples[Math.ceil(q * n) - 1].toFixed(2));
  data.metrics[name] = {
    n,
    p50_ms: p(0.5),
    p95_ms: p(0.95),
    p99_ms: p(0.99),
    ops_s: Math.round((n * 1000) / elapsed),
    cpu_ms: Math.round((used.user + used.system) / 1000),
  };
}
try {
  const actors = [];
  for (let i = 0; i < 4; i++) {
    const { token } = await store.fresh(
      profile.parse(fixture),
      history ? "web" : "eval",
    );
    const { uid } = await store.authenticate(token);
    for (let j = 0; j < (history ? 30 : 10); j++) {
      await store.run(
        uid,
        (a) => {
          execute(a, "add_to_cart", { dish_id: "D0001" });
          execute(a, "preview_order", {});
          execute(a, "place_order", {
            confirmation_id: a.pending.confirmation_id,
          });
        },
        true,
      );
    }
    actors.push({
      uid,
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
      },
    });
  }
  const read = (i) =>
    store.run(
      actors[i].uid,
      (a) => assert.equal(a.orders.length, 10),
      false,
      "recent",
    );
  const state = async (i) => {
    const r = await fetch(origin + "/api/state", {
      headers: actors[i].headers,
      signal: AbortSignal.timeout(15000),
    });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).orders.length, 10);
  };
  const ask = async (i) => {
    const r = await fetch(origin + "/api/chat", {
      method: "POST",
      headers: actors[i].headers,
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        message: "Suggest a vegetarian lunch within ₹400",
      }),
    });
    assert.equal(r.status, 200);
    const payload = await r.text();
    assert.equal(payload.includes("event: reply"), true);
    assert.equal(payload.includes('"kind":"suggest"'), true);
  };
  for (const fn of [read, state, ask])
    await Promise.all(actors.map((_, i) => fn(i)));
  await measure("recent_store", 200, read);
  await measure("state_http", 200, state);
  await measure("chat_http", 80, ask);
  if (history) {
    // Each lane follows the first cursor repeatedly within its account quota.
    const cursors = await Promise.all(
      actors.map(async ({ headers }) => {
        const r = await fetch(origin + "/api/orders", {
          headers,
          signal: AbortSignal.timeout(15000),
        });
        assert.equal(r.status, 200);
        const { next_cursor } = await r.json();
        assert.ok(next_cursor);
        return next_cursor;
      }),
    );
    const nextPage = async (i) => {
      const r = await fetch(
        origin + "/api/orders?cursor=" + encodeURIComponent(cursors[i]),
        {
          headers: actors[i].headers,
          signal: AbortSignal.timeout(15000),
        },
      );
      assert.equal(r.status, 200);
      const page = await r.json();
      assert.equal(page.orders.length, 10);
      assert.ok(page.next_cursor && page.next_cursor !== cursors[i]);
    };
    await Promise.all(actors.map((_, i) => nextPage(i)));
    await measure("history_http", 200, nextPage);
  }
  data.peak_rss_mib = Math.round(process.resourceUsage().maxRSS / 1024);
  console.log(JSON.stringify(data));
} finally {
  server.closeAllConnections();
  server.close();
}
