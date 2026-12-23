import { execFileSync } from "node:child_process";
import { test } from "vitest";

test("the public results match all three archived evaluation reports", () => {
  execFileSync(process.execPath, ["tests/evidence-data.mjs"]);
});
