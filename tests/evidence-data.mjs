import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

// Export aggregates only. Keep prompts and individual traces out of the web build.
const runs = [
  ["hosted-e4ad9ec", "Hosted retest"],
  ["hosted", "Earlier hosted run"],
  ["rules", "Local rules"],
];
const rows = runs.map(([name, label]) => {
  const { summary: s, reports } = JSON.parse(
    readFileSync("benchmarks/release/" + name + ".json", "utf8"),
  );
  assert.deepEqual(
    reports.map((r) => r.id),
    Array.from({ length: 40 }, (_, i) => i + 1),
  );
  assert.equal(s.total, reports.length);
  assert.equal(s.passed, reports.filter((r) => r.passed).length);
  assert.deepEqual(
    s.failed,
    reports.filter((r) => !r.passed).map((r) => r.id),
  );
  assert.equal(
    s.purchases,
    reports.filter((r) => r.placed_total != null).length,
  );
  assert.equal(
    s.violations,
    reports.reduce((n, r) => n + r.violations, 0),
  );
  const latency = reports.map((r) => r.latency_ms).sort((a, b) => a - b);
  assert.equal(s.p95_ms, latency[Math.ceil(s.total * 0.95) - 1]);
  if (name === "hosted-e4ad9ec") {
    assert.equal(
      reports.filter(
        (r) => !r.local_command && r.model === "gemini-3.5-flash-lite",
      ).length,
      34,
    );
    assert.equal(reports.filter((r) => r.local_command).length, 5);
    assert.deepEqual(
      reports.filter((r) => r.model === "rules-fallback").map((r) => r.id),
      [1],
    );
    assert.deepEqual(s.model_mismatches, [1]);
    assert.equal(s.model_usd, null);
  }
  return {
    label,
    passed: s.passed,
    total: s.total,
    failed: s.failed,
    purchases: s.purchases,
    p95: s.p95_ms,
    violations: s.violations,
    errors: s.errors,
  };
});
const file = "apps/web/evidence.json";
if (process.argv.includes("--write"))
  writeFileSync(file, JSON.stringify(rows, null, 2) + "\n");
else assert.deepEqual(rows, JSON.parse(readFileSync(file, "utf8")));
