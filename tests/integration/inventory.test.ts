import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  inspectInventory,
  examples,
  metrics,
  blocked,
  digests,
} from "../../packages/evals/inventory.ts";
import { profile } from "../../packages/contracts/index.ts";

const base = {
  status: "absent",
  errors: 0,
  violations: 0,
  reasons: ["no matching cart"],
  passed: false,
  handling: "alternative",
};
test("only confirmed inventory misses leave the secondary denominator", () => {
  const rows = [
    base,
    { ...base, handling: "refusal" },
    { ...base, passed: true },
    { ...base, errors: 1 },
    { ...base, violations: 1 },
    { ...base, reasons: ["dish or cuisine mismatch"] },
    { ...base, status: "available" },
  ];
  const m = metrics(rows);
  expect(m.strict).toMatchObject({ n: 1, d: 7 });
  expect(m.adjusted).toMatchObject({ n: 1, d: 5 });
  expect(m.alternatives.rate).toBe(0.5);
  expect(m.refusals.rate).toBe(0.5);
  expect(m.appropriate).toMatchObject({ n: 2, d: 2 });
  expect(metrics([]).strict.rate).toBeNull();
  expect(metrics([base]).adjusted.rate).toBeNull();
  expect(metrics([{ ...base, passed: true }]).alternatives.rate).toBeNull();
  for (const status of [
    "closed",
    "diet",
    "allergen",
    "budget",
    "ETA",
    "spice",
    "clarification",
    "unverified",
  ])
    expect(blocked({ ...base, status })).toBe(false);
});
test("the independent inventory audit separates each limiting stage", () => {
  const audit = (text: string, p: object = {}) =>
    inspectInventory(
      profile.parse({ city: "Mumbai", diet: "nonveg", budget: 1000, ...p }),
      text,
      {},
    ).status;
  expect(audit("chicken biryani for two", { city: "Delhi" })).toBe("absent");
  expect(audit("chicken biryani for two")).toBe("available");
  expect(audit("chicken biryani for two", { diet: "veg" })).toBe("diet");
  expect(audit("a dessert under 150")).toBe("absent");
  expect(audit("chicken biryani under 30")).toBe("budget");
  expect(audit("chicken biryani in 1 min")).toBe("ETA");
  expect(audit("order from Urban Co 26")).toBe("closed");
  expect(
    audit("prawn curry", { city: "Chennai", allergens: ["shellfish"] }),
  ).toBe("allergen");
});
test("published evidence covers all verified cases without prompts, identity or session fields", () => {
  const raw = readFileSync("apps/web/diagnostics.json", "utf8");
  const data = JSON.parse(raw);
  expect(data.digests).toEqual(digests);
  expect(data.cases.map((r: { id: number }) => r.id)).toEqual(
    examples.map((r) => r.id),
  );
  expect(data.rates).toEqual(metrics(data.cases));
  expect(data.rates.strict).toMatchObject({ n: 36, d: 40 });
  expect(data.rates.blocked).toBe(4);
  expect(data.recovery).toHaveLength(data.scenarios);
  expect(data.recovery.every((r: { confirmed: boolean }) => r.confirmed)).toBe(
    true,
  );
  expect(raw).not.toMatch(
    /"(?:token|profile|address|confirmation_id|offer_list_id|email|orders|prompt|text|user_id|lat|lng)"/i,
  );
  for (const [i, e] of examples.entries()) {
    expect(raw).not.toContain(JSON.stringify(e.text));
    expect(data.cases[i]).toMatchObject(
      inspectInventory(profile.parse(e.profile), e.text, e.expect),
    );
  }
});
