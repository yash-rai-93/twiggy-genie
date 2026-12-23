// Offline end-to-end check. Use a private directory so mock data never replaces evidence.
import assert from "node:assert/strict";
import { readFileSync, mkdtempDisposableSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const mode = process.argv[2];
assert(
  ["healthy", "refusal", "limited", "read-error", "unknown-cost"].includes(
    mode,
  ),
);
const corpus = readFileSync(".data/intents.json", "utf8");
const data = resolve(".data");
using sandbox = mkdtempDisposableSync(join(tmpdir(), "twiggy-offline-"));
process.chdir(sandbox.path);
symlinkSync(data, ".data", "dir");
process.env = {
  STORE: "memory",
  GENIE_MODEL: "rules",
  GENIE_RANKING: "weighted",
  TWIGGY_SYNTHETIC_OPENAI_KEY: "offline-placeholder",
  TWIGGY_SYNTHETIC_MAX_CALLS: mode === "limited" ? "1" : "40",
};
process.argv = [
  ...process.argv.slice(0, 2),
  "--provider=gpt-5.4",
  "--allow-paid-synthetic",
];
const loopback = globalThis.fetch;
let calls = 0;
let readFailed = false;
globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.protocol === "http:" && url.hostname === "127.0.0.1") {
    if (
      mode === "read-error" &&
      !readFailed &&
      calls === 1 &&
      url.pathname === "/api/state"
    ) {
      readFailed = true;
      return new Response(null, { status: 503 });
    }
    return loopback(input, options);
  }
  assert.equal(url.href, "https://api.openai.com/v1/responses");
  calls++;
  if (mode === "unknown-cost" && calls === 2)
    return new Response(null, { status: 429 });
  const refusal = mode === "refusal" && calls === 2;
  const text = JSON.stringify({
    query: null,
    cuisine: null,
    diet: null,
    quantity: null,
    budget: null,
    excluded: [],
    eta: null,
    spice: null,
    unsupportedAllergy: null,
  });
  return Response.json({
    status: "completed",
    model: "gpt-5.4-2026-03-05",
    output: [
      {
        type: "message",
        role: "assistant",
        status: "completed",
        content: [
          refusal
            ? { type: "refusal", refusal: "offline" }
            : { type: "output_text", text },
        ],
      },
    ],
    usage: {
      input_tokens: 100,
      output_tokens: 20,
      input_tokens_details: { cached_tokens: 40 },
      output_tokens_details: { reasoning_tokens: 3 },
    },
  });
};
await import("../packages/evals/run.ts");
const raw = readFileSync("results/gpt-5.4.json", "utf8");
assert(
  !raw.includes("offline-placeholder") &&
    !raw.includes(JSON.parse(corpus)[0].text),
);
const { summary: s, reports } = JSON.parse(raw);
assert.equal(calls, mode === "limited" ? 1 : 35);
assert.equal(s.attempted_calls, calls);
assert.equal(s.total, 40);
assert.equal(readFailed, mode === "read-error");
assert.equal(s.passed, readFailed ? 35 : 36);
assert.deepEqual(s.failed, readFailed ? [1, 15, 20, 29, 34] : [15, 20, 29, 34]);
assert.equal(s.errors, Number(readFailed));
assert.equal(s.violations, 0);
assert.equal(s.local_command_ids.length, 5);
assert.equal(
  s.fallback_ids.length,
  mode === "limited"
    ? 34
    : mode === "refusal" || mode === "unknown-cost"
      ? 1
      : 0,
);
assert.deepEqual(s.model_mismatches, s.fallback_ids);
const measured = calls - Number(mode === "unknown-cost");
assert.equal(s.unknown_cost_calls, calls - measured);
assert.equal(s.input_tokens, measured * 100);
assert.equal(s.output_tokens, measured * 20);
assert.equal(s.cached_input_tokens, measured * 40);
assert.equal(s.reasoning_tokens, measured * 3);
assert.equal(s.actual_charge_usd, null);
assert.equal(
  reports.filter((r) => r.extraction?.outcome === "refusal").length,
  mode === "refusal" ? 1 : 0,
);
if (mode === "limited") {
  assert.equal(
    reports.filter((r) => r.extraction?.outcome === "budget").length,
    34,
  );
  assert(reports.slice(1).every((r) => r.usd === 0));
}
if (readFailed) {
  assert.equal(reports[0].kind, "error");
  assert.equal(reports[0].usd, 0.00046);
}
if (mode === "unknown-cost") {
  assert.equal(reports[1].extraction.http_status, 429);
  assert.equal(reports[1].usd, null);
  assert.equal(s.model_usd, null);
} else {
  assert(Math.abs(s.model_usd - 0.00046 * calls) < 1e-9);
  assert.equal(
    reports.reduce((sum, r) => sum + r.usd, 0),
    s.model_usd,
  );
}
if (mode !== "healthy") assert.equal(s.model_usd_per_success, null);
else assert(Math.abs(s.model_usd_per_success - (0.00046 * calls) / 36) < 1e-9);
assert.equal(process.exitCode ?? 0, mode === "healthy" ? 0 : 1);
process.exitCode = 0;
console.log("Offline GPT gate verified", mode);
