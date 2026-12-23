// Fifteen specific assertions from the ordinary integration suite. Keep the strict benchmark separate.
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { basename, join } from "node:path";
import { readFileSync, mkdtempDisposableSync } from "node:fs";
import { fileURLToPath } from "node:url";

const scenarios = [
  ["conversation", "untrusted restaurant 7 never controls a chat action"],
  ["conversation", "a late Jain request blocks a non-Jain cart"],
  [
    "conversation",
    "late restriction avoid milk, soy and peanuts blocks the entire preview",
  ],
  ["conversation", "Hinglish quantity changes preserve a hard cap"],
  [
    "conversation",
    "HTTP consent follows only the visible preview, twice above ₹2,000",
  ],
  [
    "providers",
    "Hinglish limits, diet and allergens survive conflicting model hints",
  ],
  [
    "providers",
    "invalid Responses output 0 falls back to local rules without retry",
  ],
  ["recovery", "no savoury substitutes in Mumbai"],
  [
    "recovery",
    "Hinglish inspection is read only and one explicit selection previews the inspected item",
  ],
  ["recovery", "no purchase for second and confirm"],
  ["recovery", "reject stale selection changedPrice"],
  ["recovery", "reject stale selection preferences"],
  [
    "groups",
    "voice cannot reach either destructive tool or cross into a shared cart",
  ],
  [
    "groups",
    "a ready diner's edit racing the host lock cannot change a locked receipt",
  ],
  [
    "live-model",
    "only the pinned reviewed model can spend, no more than 200 reservations per UTC day",
  ],
];
// Run the real controllers on loopback with fake provider responses. Do not
// inherit a configured store, provider, token, Redis or evaluation endpoint.
const names = scenarios.map(([, name]) => RegExp.escape(name));
const files = [
  ...new Set(
    scenarios.map(([file]) => "tests/integration/" + file + ".test.ts"),
  ),
];
const root = fileURLToPath(new URL("../", import.meta.url));
using work = mkdtempDisposableSync(join(root, ".regression-"));
const output = join(work.path, "report.json");
execFileSync(
  process.execPath,
  [
    "node_modules/vitest/vitest.mjs",
    "run",
    ...files,
    "--reporter=json",
    "--outputFile=" + output,
    "--testNamePattern",
    "^(?:" + names.join("|") + ")$",
  ],
  {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 4 * 1024 * 1024,
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      STORE: "memory",
      GENIE_MODEL: "rules",
      NODE_ENV: "test",
    },
  },
);
const report = JSON.parse(readFileSync(output, "utf8"));
// Vitest can exit successfully if a renamed test stops matching the filter.
// Verify full names and source files, including all parameterised cases.
const passed = report.testResults.flatMap((file) =>
  file.assertionResults
    .filter((t) => t.status === "passed")
    .map((t) => [basename(file.name, ".test.ts"), t.fullName]),
);
assert.equal(scenarios.length, 15);
assert.equal(new Set(names).size, 15);
assert.deepEqual(passed.sort(), scenarios.slice().sort());
for (const [suite, title] of scenarios) console.log("PASS", suite, "·", title);
console.log("15/15 passed in memory. No hosted evaluation.");
