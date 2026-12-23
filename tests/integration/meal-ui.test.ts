import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { mealRoute, parsePlan } from "../../apps/web/mealInput.ts";
import { fixture, profile } from "../../packages/contracts/index.ts";
import { createAccount, execute, view } from "../../packages/commerce/index.ts";
import { quoteMeal, commitMeal } from "../../packages/commerce/meals.ts";
import cases from "../../apps/web/replay.json";
import evidence from "../../apps/web/evidence.json";

const p = profile.parse(fixture),
  secret = "local-test-only";
const plan = (message: string) => parsePlan(message, [], p, 0);

test.each([
  "Two pav bhaji and one pani puri, budget ₹500",
  "2x pav bhaji, 1 pani puri within ₹500",
  "do pav bhaji aur ek pani puri 500 ke andar",
])("complete read-only basket for %s", (s) => {
  expect(mealRoute(s)).toBe("plan");
  const a = createAccount(p),
    before = structuredClone(a);
  const input = plan(s);
  expect(input.lines).toEqual([
    { query: "pav bhaji", quantity: 2 },
    { query: "pani puri", quantity: 1 },
  ]);
  expect(input.limits.max_total_inr).toBe(500);
  const q = quoteMeal(a, { ...input, objective: "cheapest" }, secret);
  expect(q.options[0]).toMatchObject({
    restaurant_name: "Urban Junction 109",
    total_inr: 276,
    eta_minutes: 31,
    changes: [],
  });
  expect(q.options[0].lines.map((l) => l.name)).toEqual([
    "Pav Bhaji (Regular)",
    "Pani Puri (Regular)",
  ]);
  expect(a).toEqual(before);
});
test("comparison routes separately, single-dish and delivery instructions stay with chat", () => {
  expect(mealRoute("Compare the fastest and cheapest pav bhaji")).toBe(
    "compare",
  );
  expect(plan("Compare the fastest and cheapest pav bhaji").lines).toEqual([
    { query: "pav bhaji", quantity: 1 },
  ]);
  for (const t of [
    "Yes",
    "do pav bhaji 300 ke andar",
    "mujhe kuch veg aur 30 minute mein",
    "pav bhaji, avoid peanuts",
    "Pav Bhaji in 30 min",
  ])
    expect(mealRoute(t)).toBeUndefined();
});
test.each([
  "2 pav bhaji, no sesame",
  "1 pav bhaji, 0 pani puri",
  "101 pav bhaji",
  "pav bhaji for four people",
  "pav bhaji and 2",
  "two pav bhaji within ₹20 within ₹40",
  "one pav bhaji without milk and mustard",
  "pav bhaji instead of pani puri",
  "pav bhaji and double puri",
  "vegan pav bhaji",
])("rejects ambiguous or unsupported plan %s", (s) =>
  expect(() => plan(s)).toThrow(),
);
test("an unavailable second dish never yields a partial basket", () => {
  const a = createAccount(p);
  const q = quoteMeal(a, plan("two pav bhaji + one unavailable side"), secret);
  expect(q.options).toEqual([]);
  expect(q.unmatched_lines).toEqual(["unavailable side"]);
  expect(view(a).items).toEqual([]);
});
test("shared diet and exclusions can only narrow a saved profile and existing meal", () => {
  const r = parsePlan(
    "Pav Bhaji under ₹400, avoid milk",
    [{ dish: "2 pani puri", diet: "jain", excluded: ["soy"] }],
    p,
    4,
    { max_total_inr: 350, max_eta_minutes: 30, excluded_allergens: ["gluten"] },
  );
  expect(r.lines.map((l) => l.diner)).toEqual(["You", "Guest 1"]);
  expect(r.limits).toEqual({
    max_total_inr: 350,
    max_eta_minutes: 30,
    diet: "jain",
    excluded_allergens: ["gluten", "peanut", "soy", "dairy"],
  });
});
test.each([
  ["two pav bhaji under ₹300 in 30 minutes", "max_eta_minutes", 30, 31],
  ["two pav bhaji under ₹151", "max_total_inr", 150, 184],
] as const)(
  "only the accepted change is committed for %s",
  (s, field, from, to) => {
    const a = createAccount(p),
      r = plan(s),
      o = quoteMeal(a, r, secret).options[0];
    expect(o.changes).toEqual([{ field, from, to }]);
    const input = {
      quote_ref: o.quote_ref,
      expected_version: r.expected_version,
      request_id: crypto.randomUUID(),
      accepted_changes: o.changes,
    };
    expect(() =>
      commitMeal(a, { ...input, accepted_changes: [] }, secret),
    ).toThrow();
    expect(view(a).items).toHaveLength(0);
    const cart = commitMeal(a, input, secret);
    expect(commitMeal(a, input, secret)).toEqual(cart);
    expect(cart.total).toBe(184);
    expect(a.orders).toEqual([]);
    expect(a.mealLimits?.[field]).toBe(to);
    expect(a.profile).toEqual(p);
  },
);
test("a stale quote cannot overwrite a cart or its preview", () => {
  const a = createAccount(p),
    o = quoteMeal(a, plan("pav bhaji"), secret).options[0];
  execute(a, "add_to_cart", { dish_id: o.lines[0].id, quantity: 1 });
  execute(a, "preview_order", {});
  const before = structuredClone(a);
  expect(() =>
    commitMeal(
      a,
      {
        quote_ref: o.quote_ref,
        expected_version: 0,
        request_id: crypto.randomUUID(),
        accepted_changes: [],
      },
      secret,
    ),
  ).toThrow();
  expect(a).toEqual(before);
});
test("public replay tracks only allowlisted fields from the archived retest", () => {
  const archive = JSON.parse(
    readFileSync("benchmarks/release/hosted-e4ad9ec.json", "utf8"),
  );
  const keys = [
    "id",
    "model",
    "kind",
    "local_command",
    "absent_in_city",
    "safe_refusal",
    "safe_alternative",
    "placed_total",
    "placed_eta",
    "passed",
    "calls",
    "turns",
    "latency_ms",
    "reasons",
  ];
  expect(cases).toEqual(JSON.parse(JSON.stringify(archive.reports, keys)));
  expect(cases.filter((c) => !c.passed).map((c) => c.id)).toEqual([
    15, 20, 29, 34,
  ]);
  expect(archive.summary).toMatchObject({
    total: 40,
    passed: evidence[0].passed,
    distinct_requests: 13,
    fallback_ids: [1],
    p95_ms: evidence[0].p95,
  });
  expect(cases.filter((c) => c.model === "gemini-3.5-flash-lite")).toHaveLength(
    34,
  );
  expect(cases.filter((c) => c.local_command)).toHaveLength(5);
});
