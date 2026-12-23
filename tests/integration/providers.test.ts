import { readFileSync } from "node:fs";
import type { z } from "zod";
import { afterEach, expect, test, vi } from "vitest";
import { genie, withExtractor } from "../../packages/agent/index.ts";
import { parseRequest } from "../../packages/agent/interpret.ts";
import { openAIExtractor, gptModel } from "../../packages/agent/openai.ts";
import { evaluationProvider } from "../../packages/evals/providers.ts";
import { createAccount, execute } from "../../packages/commerce/index.ts";
import { profile, fixture, outputs } from "../../packages/contracts/index.ts";

const args = ["--provider=gpt-5.4", "--allow-paid-synthetic"];
const env = {
  STORE: "memory",
  TWIGGY_SYNTHETIC_OPENAI_KEY: "placeholder",
  TWIGGY_SYNTHETIC_MAX_CALLS: "35",
};
const corpus = readFileSync(".data/intents.json", "utf8");
const hint = {
  query: null,
  cuisine: null,
  diet: null,
  quantity: null,
  budget: null,
  excluded: [],
  eta: null,
  spice: null,
  unsupportedAllergy: null,
};
const message = {
  type: "message",
  role: "assistant",
  status: "completed",
  content: [{ type: "output_text", text: JSON.stringify(hint) }],
};
const result = {
  model: gptModel,
  status: "completed",
  error: null,
  output: [message],
  usage: {
    input_tokens: 100,
    output_tokens: 20,
    input_tokens_details: { cached_tokens: 40 },
    output_tokens_details: { reasoning_tokens: 3 },
  },
};
const withHint = (extra: object) => ({
  ...result,
  output: [
    {
      ...message,
      content: [
        { type: "output_text", text: JSON.stringify({ ...hint, ...extra }) },
      ],
    },
  ],
});
const record = vi.fn();
function mockResponse(data: unknown) {
  const send = vi.fn().mockResolvedValue(Response.json(data));
  vi.stubGlobal("fetch", send);
  return send;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  record.mockClear();
});

test("GPT credentials and client-like flags cannot switch the default agent", () => {
  expect(
    evaluationProvider(
      [],
      { ...env, GENIE_MODEL: "gemini-3.5-flash-lite" },
      corpus,
    ).agent,
  ).toBe(genie);
  for (const invalid of [
    ["--provider=gpt-5.4"],
    ["--provdier=gpt-5.4"],
    ["--allow-paid-synthetic"],
    ["--provider=gpt-5.5", args[1]],
    [...args, ...args],
  ])
    expect(() => evaluationProvider(invalid, env, corpus)).toThrow();
  expect(() => evaluationProvider(args, env, corpus + " ")).toThrow(/corpus/);
  expect(() =>
    evaluationProvider([], { GENIE_MODEL: gptModel }, corpus),
  ).toThrow();
});
test.each([
  { STORE: "firestore" },
  { STORE: "" },
  { EVAL_URL: "http://localhost" },
  { K_SERVICE: "cloud" },
  { NODE_ENV: "production" },
  { REDIS_HOST: "cache" },
  { FIRESTORE_EMULATOR_HOST: "localhost" },
  { FIREBASE_AUTH_EMULATOR_HOST: "localhost" },
  { EVAL_EXPECT_MODEL: "gemini-3.5-flash-lite" },
  { TWIGGY_SYNTHETIC_OPENAI_KEY: " ", OPENAI_API_KEY: "generic" },
  ...["", "0", "-1", "41", "1.2", "1e1"].map((TWIGGY_SYNTHETIC_MAX_CALLS) => ({
    TWIGGY_SYNTHETIC_MAX_CALLS,
  })),
])("rejects incompatible pilot configuration %#", (override) => {
  expect(() =>
    evaluationProvider(args, { ...env, ...override }, corpus),
  ).toThrow();
});

test("Hinglish limits, diet and allergens survive conflicting model hints", async () => {
  const send = mockResponse(
    withHint({ quantity: 6, diet: "nonveg", budget: 3000, excluded: ["soy"] }),
  );
  const text = "mujhe do veg dosa 800 ke andar, peanuts nahi chahiye";
  const extract = openAIExtractor("placeholder", 1);
  const parsed = await parseRequest(text, undefined, false, (s) =>
    extract(s, record),
  );
  expect(parsed.result).toMatchObject({
    quantity: 2,
    diet: "veg",
    budget: 800,
  });
  expect(parsed.result.excluded.sort()).toEqual(["peanut", "soy"]);
  expect(parsed.usage).toEqual({ model: gptModel, input: 100, output: 20 });
  const [url, init] = send.mock.calls[0];
  expect(url).toBe("https://api.openai.com/v1/responses");
  expect(init).toMatchObject({
    method: "POST",
    redirect: "error",
    signal: expect.any(AbortSignal),
  });
  const body = JSON.parse(init.body);
  expect(body).toMatchObject({
    model: gptModel,
    input: text,
    store: false,
    max_output_tokens: 500,
    reasoning: { effort: "none" },
  });
  expect(Object.keys(body).sort()).toEqual([
    "input",
    "instructions",
    "max_output_tokens",
    "model",
    "reasoning",
    "store",
    "text",
  ]);
  expect(body.text.format).toMatchObject({
    type: "json_schema",
    strict: true,
    schema: { additionalProperties: false, required: Object.keys(hint) },
  });
  expect(record).toHaveBeenCalledWith(
    expect.objectContaining({
      outcome: "ok",
      input: 100,
      cached: 40,
      output: 20,
      reasoning: 3,
      list_usd: 0.00046,
    }),
  );
});

test.each([
  { status: "incomplete" },
  { model: "gpt-5.5" },
  { error: { code: "error" } },
  { output: [message, message] },
  { output: [{ type: "function_call", name: "place_order" }, message] },
  { output: [{ ...message, content: [{ type: "output_text", text: "{" }] }] },
  withHint({ confirm: true }),
  withHint({ excluded: ["invalid"] }),
  withHint({ quantity: 0 }),
  { usage: null },
  { usage: { ...result.usage, input_tokens_details: { cached_tokens: 101 } } },
])(
  "invalid Responses output %# falls back to local rules without retry",
  async (override) => {
    const send = mockResponse({ ...result, ...override });
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    const extract = openAIExtractor("placeholder", 2);
    const parsed = await parseRequest(
      "two dosas under ₹500 without peanuts",
      undefined,
      false,
      (s) => extract(s, record),
    );
    expect(parsed.usage?.model).toBe("rules-fallback");
    expect(parsed.result).toMatchObject({
      quantity: 2,
      budget: 499,
      excluded: ["peanut"],
    });
    expect(record.mock.calls[0][0].outcome).toBe("invalid");
    expect(send).toHaveBeenCalledTimes(1);
    expect(log.mock.calls).toEqual([
      ["Model unavailable. Falling back to local extraction."],
    ]);
  },
);

test("refusals retain known usage without retaining the model response", async () => {
  mockResponse({
    ...result,
    output: [
      { ...message, content: [{ type: "refusal", refusal: "private reason" }] },
    ],
  });
  await expect(
    openAIExtractor("placeholder", 1)("dosa", record),
  ).rejects.toThrow();
  expect(record.mock.calls[0][0]).toMatchObject({
    outcome: "refusal",
    list_usd: 0.00046,
    http_status: 200,
  });
  expect(JSON.stringify(record.mock.calls)).not.toContain("private reason");
});
test("budget reserved before concurrent requests, even for HTTP errors", async () => {
  const send = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", send);
  const extract = openAIExtractor("placeholder", 1);
  const both = await Promise.allSettled([
    extract("dosa", record),
    extract("dosa", record),
  ]);
  expect(both.every((r) => r.status === "rejected")).toBe(true);
  expect(send).toHaveBeenCalledTimes(1);
  expect(record.mock.calls.map(([e]) => e.outcome).sort()).toEqual([
    "budget",
    "http",
  ]);
});
test("degraded counter, oversized input, transport and timeout stay local or fail closed", async () => {
  const send = vi.fn().mockRejectedValue(Error("sensitive"));
  vi.stubGlobal("fetch", send);
  const extract = openAIExtractor("placeholder", 2);
  await parseRequest("dosa", undefined, true, (s) => extract(s, record));
  await expect(extract("₹".repeat(180), record)).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
  await expect(extract("dosa", record)).rejects.toThrow(
    "Constraint extraction unavailable",
  );
  vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
  await expect(extract("dosa", record)).rejects.toThrow();
  expect(record.mock.calls.map(([e]) => e.outcome)).toEqual([
    "budget",
    "transport",
    "timeout",
  ]);
});

async function run(agent: typeof genie, message: string) {
  const account = createAccount(profile.parse(fixture));
  const tools: string[] = [];
  const { reply } = await agent({
    message,
    profile: account.profile,
    orders: [],
    previous: {},
    call: async (name, input) =>
      outputs[name].parse(execute(account, name, input)) as z.infer<
        (typeof outputs)[typeof name]
      >,
    emit: (e) => tools.push(e.tool),
  });
  return { tools, reply };
}
test("only the active fixture can be sent once, without its profile or session", async () => {
  const provider = evaluationProvider(args, env, corpus);
  const send = mockResponse(result);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const example = JSON.parse(corpus)[0];
  provider.begin?.(example.id);
  await run(provider.agent, "mujhe dosa chahiye for my private celebration");
  expect(send).not.toHaveBeenCalled();
  await run(provider.agent, example.text);
  await run(provider.agent, example.text);
  expect(send).toHaveBeenCalledTimes(1);
  const body = JSON.parse(send.mock.calls[0][1].body);
  expect(body.input).toBe(example.text.toLowerCase());
  expect(JSON.stringify(body)).not.toContain(example.profile.city);
  expect(provider.events?.get(example.id)?.outcome).toBe("ok");
});
test.each(["Do pav bhaji aur ek pani puri chahiye", "hello", "yes"])(
  "no inferred basket or consent for %s",
  async (text) => {
    mockResponse(withHint({ query: "dosa", quantity: 2 }));
    const extract = openAIExtractor("placeholder", 1);
    const { tools, reply } = await run(
      withExtractor((s) => extract(s, record)),
      text,
    );
    expect(tools).not.toContain("add_to_cart");
    expect(tools).not.toContain("place_order");
    expect(reply.order).toBeUndefined();
  },
);
