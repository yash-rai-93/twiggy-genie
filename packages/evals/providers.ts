import { createHash } from "node:crypto";
import { genie, splitVenue, withExtractor } from "../agent/index.ts";
import {
  gptModel,
  openAIExtractor,
  type Measurement,
} from "../agent/openai.ts";

// The evaluation listener also serves ordinary HTTP routes. Do not pass any
// caller-controlled string to OpenAI, even when a pilot is running locally.
const corpusHash =
  "9135aee90a94cc974c912253203610d96d07e3c94f9afa4b1b42bd012df0a2bc";
export function evaluationProvider(
  args: string[],
  env: NodeJS.ProcessEnv,
  corpus: string,
) {
  const expected = env.EVAL_EXPECT_MODEL?.trim() || undefined;
  const selected = args.find((arg) => arg.startsWith("--provider"));
  if (!selected) {
    if (
      args.some((arg) => arg.startsWith("-")) ||
      expected?.startsWith("gpt-") ||
      /^(?:openai|gpt-)/i.test(env.GENIE_MODEL ?? "")
    )
      throw Error("Use explicit synthetic GPT selection");
    return { agent: genie, expected, events: undefined, begin: undefined };
  }
  if (
    selected !== "--provider=gpt-5.4" ||
    args.length !== 2 ||
    !args.includes("--allow-paid-synthetic")
  )
    throw Error(
      "Explicit GPT-5.4 selection and synthetic pilot authorisation required",
    );
  if (
    env.EVAL_URL ||
    env.K_SERVICE ||
    env.NODE_ENV === "production" ||
    env.STORE !== "memory" ||
    env.REDIS_HOST ||
    env.FIRESTORE_EMULATOR_HOST ||
    env.FIREBASE_AUTH_EMULATOR_HOST ||
    (expected && expected !== gptModel)
  )
    throw Error(
      "GPT pilot requires isolated local memory and its pinned model",
    );
  if (createHash("sha256").update(corpus).digest("hex") !== corpusHash)
    throw Error("Unrecognised synthetic corpus");
  const examples = new Map<number, string>(
    JSON.parse(corpus).map((e: { id: number; text: string }) => [
      e.id,
      splitVenue(e.text).foodText,
    ]),
  );
  const events = new Map<number, Measurement>();
  const key = env.TWIGGY_SYNTHETIC_OPENAI_KEY?.trim();
  if (
    !key ||
    !/^(?:[1-9]|[1-3][0-9]|40)$/.test(env.TWIGGY_SYNTHETIC_MAX_CALLS ?? "")
  )
    throw Error(
      "Supply dedicated synthetic credentials and an explicit 1–40 call limit",
    );
  let current: number | undefined;
  const extract = openAIExtractor(key, Number(env.TWIGGY_SYNTHETIC_MAX_CALLS));
  const agent = withExtractor(async (text) => {
    const approved = current !== undefined ? examples.get(current) : undefined;
    if (
      !approved ||
      text !== approved ||
      current === undefined ||
      events.has(current)
    )
      throw Error("Outside synthetic case");
    const id = current;
    examples.delete(id);
    return extract(approved, (event) => events.set(id, event));
  });
  return {
    agent,
    expected: gptModel,
    events,
    begin: (id: number) => {
      current = id;
    },
  };
}
