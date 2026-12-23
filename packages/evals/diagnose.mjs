// A strictly local evidence builder. Run after npm run data from the repo root.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { auditRequest, sameCart } from "./audit.ts";
import {
  blocked,
  digests,
  examples,
  inspectInventory,
  metrics,
} from "./inventory.ts";

const isolated = {
  PATH: process.env.PATH,
  STORE: "memory",
  GENIE_MODEL: "rules",
  GENIE_RANKING: "weighted",
  EVAL_EXPECT_MODEL: "rules",
};
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const revision = git("rev-parse", "HEAD");
const timestamp = new Date().toISOString();
assert.equal(
  git(
    "status",
    "--porcelain",
    "--",
    "packages/agent",
    "packages/commerce",
    "packages/catalogue",
    "packages/recommendations",
    "packages/contracts",
    "apps/server",
    "packages/evals/run.ts",
    "packages/evals/audit.ts",
  ),
  "",
  "Commit the app and scorer before recording their revision",
);
execFileSync(process.execPath, ["--import", "tsx", "packages/evals/run.ts"], {
  env: isolated,
  stdio: "inherit",
});
const { reports, summary } = JSON.parse(
  readFileSync("results/latest.json", "utf8"),
);
assert.deepEqual(
  reports.map((r) => r.id),
  examples.map((e) => e.id),
);
assert.deepEqual(summary.models, ["rules"]);
assert.equal(summary.total, 40);
assert.equal(summary.errors + summary.violations, 0);
process.env = isolated;
const { createApp } = await import("../../apps/server/app.ts");
const { genie } = await import("../agent/index.ts");
const server = createApp(undefined, genie).listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port + "/api/";
async function session(profile) {
  const headers = { "Content-Type": "application/json" };
  async function request(path, body) {
    const response = await fetch(origin + path, {
      method: body ? "POST" : "GET",
      body: body && JSON.stringify(body),
      redirect: "error",
      headers,
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, 200);
    return response;
  }
  const { token } = await (await request("eval/token", profile)).json();
  headers.Authorization = "Bearer " + token;
  let list;
  return {
    state: async () => (await request("state")).json(),
    say: async (message, confirmation_id) => {
      const raw = await (
        await request("chat", { message, confirmation_id, offer_list_id: list })
      ).text();
      const reply = JSON.parse(raw.split("event: reply\ndata: ")[1]);
      list = reply.offer_list_id;
      return reply;
    },
  };
}
function clean(d, qty) {
  return {
    name: d.name,
    restaurant: d.restaurant_name,
    unit: d.price,
    total: qty * d.price,
    minutes: d.eta_minutes,
    diet: d.veg_type,
  };
}
async function evidence(example, row) {
  const p = { budget: 500, ...example.profile };
  const inventory = inspectInventory(p, example.text, example.expect);
  const entry = {
    ...inventory,
    id: row.id,
    passed: row.passed,
    kind: row.kind,
    reasons: row.reasons,
    errors: Number(row.kind === "error"),
    violations: row.violations,
    latency_ms: row.latency_ms,
    handling: "none",
    offers: [],
  };
  if (!blocked(entry)) return entry;
  const audit = auditRequest(p, example.text, example.expect);
  const guest = await session(p);
  const answer = await guest.say(example.text);
  const state = await guest.state();
  assert.equal(answer.kind, row.kind);
  assert(!answer.preview && !state.cart.items.length && !state.orders.length);
  // Independently require a shared ingredient, dish family or dessert category
  // for the observable claims supported by this report. Unknowns stay unverified.
  if (
    row.safe_alternative &&
    answer.offers?.length &&
    answer.offers.length <= 3 &&
    answer.offer_quantity === inventory.quantity
  ) {
    const aligns = (d) =>
      inventory.target === "dessert"
        ? /^desserts?$/i.test(d.cuisine)
        : inventory.target
            .split(" ")
            .some((w) => d.name.toLowerCase().split(" ").includes(w)) ||
          (/\bbiryani\b/.test(inventory.target) && /\brice\b/i.test(d.name));
    if (
      answer.offers.every(
        (d) =>
          audit.safe(d, inventory.quantity) &&
          aligns(d) &&
          answer.alternatives?.[d.id],
      )
    ) {
      entry.handling = "alternative";
      entry.offers = answer.offers.map((d) => ({
        ...clean(d, inventory.quantity),
        why: answer.alternatives[d.id],
      }));
    }
  } else if (
    row.safe_refusal &&
    answer.kind === "refuse" &&
    !answer.offers?.length &&
    answer.text.includes(p.city) &&
    answer.text.includes("?")
  ) {
    entry.handling = "refusal";
    entry.explanation = answer.text;
  }
  return entry;
}
// Separate acceptance exercises. These never contribute a strict pass.
const journeys = [
  [
    "Delhi",
    "Second option for two",
    "show chicken biryani for two under 500",
    "I'll take the second one",
    1,
  ],
  [
    "Pune",
    "Hinglish selection",
    "mujhe do chicken biryani chahiye",
    "haan pehla wala",
    0,
  ],
  [
    "Bengaluru",
    "Two portions excluding dairy",
    "two pizzas under 500 without dairy",
    "first option",
    0,
  ],
  [
    "Delhi",
    "Inspect before choosing",
    "chicken biryani for two",
    "Dusra wala dikhao",
    1,
  ],
];
async function recover([city, label, text, choice, index]) {
  const p = {
    city,
    diet: "nonveg",
    allergens: text.includes("without dairy") ? ["dairy"] : [],
    budget: 500,
  };
  const guest = await session(p);
  const r = await guest.say(text);
  const d = r.offers?.[index];
  assert(d && r.alternatives?.[d.id] && r.offer_quantity === 2 && !r.preview);
  const audit = auditRequest(p, text, {});
  assert(audit.safe(d, 2));
  const empty = async () => {
    const s = await guest.state();
    assert.equal(s.orders.length + s.cart.items.length, 0);
  };
  await empty();
  let chosen = await guest.say(choice);
  if (choice.endsWith("dikhao")) {
    assert.equal(chosen.offers?.[0].id, d.id);
    await empty();
    chosen = await guest.say("haan pehla wala");
  }
  const preview = chosen.preview;
  const before = await guest.state();
  assert(
    preview &&
      before.orders.length === 0 &&
      sameCart(before.cart, preview) &&
      audit.valid(preview),
  );
  assert.equal(preview.items.length, 1);
  assert.equal(preview.items[0].id, d.id);
  assert.equal(preview.items[0].quantity, 2);
  const order = (await guest.say("yes", preview.confirmation_id)).order;
  const after = await guest.state();
  assert(
    order &&
      order.total === preview.total &&
      order.items.length === 1 &&
      order.items[0].id === d.id &&
      order.items[0].quantity === 2,
  );
  assert.equal(after.cart.items.length, 0);
  assert.equal(after.orders.length, 1);
  assert.equal(after.orders[0].order_id, order.order_id);
  return { city, label, ...clean(d, 2), quantity: 2, confirmed: true };
}
try {
  const cases = [];
  for (const [i, e] of examples.entries())
    cases.push(await evidence(e, reports[i]));
  const recovery = [];
  for (const scenario of journeys) recovery.push(await recover(scenario));
  const rates = metrics(cases);
  assert.equal(rates.strict.n, summary.passed);
  const result = {
    source: "Offline rules · local sandbox",
    revision,
    timestamp,
    digests,
    rates,
    audit: {
      errors: summary.errors,
      violations: summary.violations,
      model: summary.models[0],
      fallbacks: summary.fallback_ids.length,
      eligible: summary.total - summary.local_command_ids.length,
      input: summary.input_tokens,
      output: summary.output_tokens,
      usd: summary.model_usd,
      p50: summary.p50_ms,
      p95: summary.p95_ms,
    },
    recovery,
    scenarios: journeys.length,
    cases,
  };
  writeFileSync(
    "apps/web/diagnostics.json",
    JSON.stringify(result, null, 2) + "\n",
  );
  console.log(rates, "Confirmed separate journeys", recovery.length);
} finally {
  server.closeAllConnections();
  server.close();
}
