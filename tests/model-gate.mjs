// Run separately from npm test. This command writes results/latest.json.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mock } from "node:test";
import { Type, FunctionCallingConfigMode } from "@google/genai";

const mode = process.argv[2];
assert(["healthy", "outage", "partial", "generic"].includes(mode));
delete process.env.EVAL_URL;
delete process.env.REDIS_HOST;
process.env.GENIE_RANKING = "weighted";
delete process.env.FIRESTORE_EMULATOR_HOST;
delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
process.env.STORE = "memory";
process.env.GENIE_MODEL = process.env.EVAL_EXPECT_MODEL = "test-model";

let calls = 0;
mock.module("@google/genai", {
  exports: {
    Type,
    FunctionCallingConfigMode,
    GoogleGenAI: class {
      models = {
        generateContent: async ({ contents }) => {
          calls++;
          if (mode === "outage" || (mode === "partial" && calls === 2))
            throw Error("Simulated outage");
          // A valid schema can still mislabel broad meal words as dish names.
          const generic =
            mode === "generic" &&
            contents.match(
              /\b(lunch|dinner|breakfast|desserts?|food|something nice)\b/i,
            )?.[0];
          return {
            functionCalls: [
              {
                name: "food_constraints",
                args: { excluded: [], ...(generic ? { query: generic } : {}) },
              },
            ],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
          };
        },
      };
    },
  },
});
await import("../packages/evals/run.ts");
const { summary } = JSON.parse(readFileSync("results/latest.json", "utf8"));
const failures = mode === "outage" ? calls : mode === "partial" ? 1 : 0;
assert.deepEqual(summary.failed, [15, 20, 29, 34]);
assert.equal(summary.input_tokens, 10 * (calls - failures));
assert.equal(summary.output_tokens, 5 * (calls - failures));
assert.equal(summary.max_calls_per_turn, 4);
assert.equal(calls, 35);
assert.equal(summary.total, 40);
assert.equal(summary.local_command_ids.length, 5);
assert.equal(summary.errors, 0);
assert.equal(summary.violations, 0);
assert.equal(summary.fallback_ids.length, failures);
assert.deepEqual(summary.model_mismatches, summary.fallback_ids);
assert.equal(process.exitCode ?? 0, failures ? 1 : 0);
process.exitCode = 0;
console.log(
  "Verified model check",
  mode,
  calls,
  "requests,",
  failures,
  "fallbacks",
);
