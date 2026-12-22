import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const rows = ["hosted", "rules"].map((name) => {
  const { summary: s, reports } = JSON.parse(
    readFileSync("benchmarks/release/" + name + ".json", "utf8"),
  );
  assert.equal(reports.length, 40);
  assert.equal(s.passed, reports.filter((r) => r.passed).length);
  return {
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
