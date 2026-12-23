import { z } from "zod";
import { constraintInstruction, parsed, type Extractor } from "./interpret.ts";

export const gptModel = "gpt-5.4-2026-03-05";
const maxOutput = 500;

// Responses strict mode requires every field. Null stands for absent evidence.
const fields = parsed.shape;
const wire = z.strictObject({
  query: fields.query.unwrap().nullable(),
  cuisine: fields.cuisine.unwrap().nullable(),
  diet: fields.diet.unwrap().nullable(),
  quantity: fields.quantity.unwrap().nullable(),
  budget: fields.budget.unwrap().nullable(),
  excluded: fields.excluded.unwrap(),
  eta: fields.eta.unwrap().nullable(),
  spice: fields.spice.unwrap().nullable(),
  unsupportedAllergy: fields.unsupportedAllergy.unwrap().nullable(),
});
const { $schema, ...schema } = z.toJSONSchema(wire);
const count = z.int().nonnegative();
const tokens = z
  .object({
    input_tokens: count.positive(),
    output_tokens: count.positive(),
    input_tokens_details: z.object({ cached_tokens: count }),
    output_tokens_details: z.object({ reasoning_tokens: count }),
  })
  .refine(
    (t) =>
      t.input_tokens_details.cached_tokens <= t.input_tokens &&
      t.output_tokens_details.reasoning_tokens <= t.output_tokens,
  );
const message = z.object({
  type: z.literal("message"),
  role: z.literal("assistant"),
  status: z.literal("completed"),
  content: z.tuple([
    z.union([
      z.object({ type: z.literal("output_text"), text: z.string() }),
      z.object({ type: z.literal("refusal") }),
    ]),
  ]),
});
const billed = z.object({ model: z.literal(gptModel), usage: tokens });
const completed = z.object({
  model: z.literal(gptModel),
  status: z.literal("completed"),
  error: z.null().optional(),
  incomplete_details: z.null().optional(),
  output: z.union([
    z.tuple([message]),
    z.tuple([z.object({ type: z.literal("reasoning") }), message]),
  ]),
});
export type Measurement = {
  http_status?: number;
  outcome:
    "ok" | "refusal" | "invalid" | "http" | "timeout" | "transport" | "budget";
  latency_ms: number;
  // Cached and reasoning tokens are subsets of the respective totals.
  input: number;
  output: number;
  cached: number;
  reasoning: number;
  list_usd: number | null;
};

export function openAIExtractor(key: string, maxCalls: number) {
  if (
    !key.trim() ||
    !Number.isSafeInteger(maxCalls) ||
    maxCalls < 1 ||
    maxCalls > 40
  )
    throw Error("Invalid synthetic request budget or credentials");
  let remaining = maxCalls;
  return async (
    text: string,
    record: (event: Measurement) => void,
  ): ReturnType<Extractor> => {
    const start = performance.now();
    const event: Measurement = {
      outcome: "budget",
      latency_ms: 0,
      input: 0,
      output: 0,
      cached: 0,
      reasoning: 0,
      list_usd: 0,
    };
    const signal = AbortSignal.timeout(10000);
    try {
      if (remaining <= 0 || Buffer.byteLength(text) > 512) throw Error();
      remaining--; // Reserve before awaiting. Never refund uncertain outcomes or retry.
      event.outcome = "transport";
      event.list_usd = null; // Once attempted, require usage before estimating cost.
      const response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        redirect: "error",
        signal,
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + key,
        },
        body: JSON.stringify({
          model: gptModel,
          store: false,
          max_output_tokens: maxOutput,
          reasoning: { effort: "none" },
          instructions:
            constraintInstruction +
            " Use null for absent fields and [] for no exclusions. Budget is in INR, eta in minutes, spice from 0 to 5.",
          input: text,
          text: {
            format: {
              type: "json_schema",
              name: "food_constraints",
              strict: true,
              schema,
            },
          },
        }),
      });
      event.http_status = response.status;
      if (!response.ok) {
        event.outcome = "http";
        throw Error();
      }
      event.outcome = "invalid";
      const body = await response.json();
      const {
        input_tokens: input,
        output_tokens: output,
        input_tokens_details,
        output_tokens_details,
      } = billed.parse(body).usage;
      const cached = input_tokens_details.cached_tokens;
      Object.assign(event, {
        input,
        output,
        cached,
        reasoning: output_tokens_details.reasoning_tokens,
        list_usd: ((input - cached) * 2.5 + cached * 0.25 + output * 15) / 1e6,
      });
      const result = completed.parse(body);
      const answer = result.output[result.output.length - 1];
      if (answer.type !== "message") throw Error();
      const content = answer.content[0];
      if (content.type === "refusal") {
        event.outcome = "refusal";
        throw Error();
      }
      const values = wire.parse(JSON.parse(content.text));
      const hint = parsed.parse(
        Object.fromEntries(
          Object.entries(values).filter(([, v]) => v !== null),
        ),
      );
      event.outcome = "ok";
      return { hint, usage: { model: gptModel, input, output } };
    } catch {
      if (signal.aborted) event.outcome = "timeout";
      throw new Error("Constraint extraction unavailable");
    } finally {
      event.latency_ms = Math.round(performance.now() - start);
      record(event);
    }
  };
}
