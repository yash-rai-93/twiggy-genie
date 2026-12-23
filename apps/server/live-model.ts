import { getApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { z } from "zod";
import { genie, withExtractor } from "../../packages/agent/index.ts";
import { gptModel, openAIExtractor } from "../../packages/agent/openai.ts";
import type { Agent } from "./app.ts";

// Owner writes the control after the synthetic gate. Browser and MCP requests
// cannot select a model, change this document or supply a secret reference.
const control = z.strictObject({
  model: z.literal(gptModel),
  phase: z.enum(["staged", "live", "disabled"]),
  version: z.string().regex(/^[1-9][0-9]{0,17}$/),
});
const path = "modelControl/gpt54";
const approval = z.strictObject({
  model: z.literal(gptModel),
  phase: z.literal("passed"),
  version: control.shape.version,
});
const receipt = "modelSpend/gpt54-readiness-v1";
const dailyBudgetMicroUsd = 5_000_000;
const attemptMicroUsd = 25_000;
const day = () => new Date().toISOString().slice(0, 10);

// The fixed short request (<=512 input bytes plus instructions/schema) has
// room for 7,000 input and 500 output tokens at $2.50/$15 per million.
// Reserve the entire $0.025 before a call, including timeouts. Never refund.
export async function reserveAttempt(db: Firestore, version: string) {
  const utc = day();
  const counter = db.doc("modelSpend/gpt54-" + utc);
  const committed = await db.runTransaction(
    async (tx) => {
      const gate = control.parse((await tx.get(db.doc(path))).data());
      if (gate.phase !== "live" || gate.version !== version || day() !== utc)
        return false;
      if (
        approval.parse((await tx.get(db.doc(receipt))).data()).version !==
        version
      )
        return false;
      const previous = await tx.get(counter);
      const count = previous.exists
        ? z.int().nonnegative().parse(previous.get("attempts"))
        : 0;
      const reserved = (count + 1) * attemptMicroUsd;
      if (reserved > dailyBudgetMicroUsd) return false;
      tx.set(counter, {
        attempts: count + 1,
        reserved_microusd: reserved,
      });
      return true;
    },
    { maxAttempts: 3 },
  );
  // A commit may finish on the next UTC day. Keep yesterday's reservation
  // spent and fall back locally instead of dispatching against a stale day.
  return committed && day() === utc;
}

function secretReader(project: string) {
  let cached: { version: string; key: string; until: number } | undefined;
  return async (version: string) => {
    if (cached?.version === version && cached.until > Date.now())
      return cached.key;
    const auth = await getApp().options.credential?.getAccessToken();
    if (!auth) throw Error("Missing runtime identity");
    const response = await fetch(
      "https://secretmanager.googleapis.com/v1/projects/" +
        project +
        "/secrets/twiggy-gpt54/versions/" +
        version +
        ":access",
      {
        headers: { Authorization: "Bearer " + auth.access_token },
        redirect: "error",
        signal: AbortSignal.timeout(3000),
      },
    );
    if (!response.ok) throw Error("Model credential unavailable");
    const key = Buffer.from(
      (await response.json()).payload.data,
      "base64",
    ).toString("utf8");
    if (!/^sk-[A-Za-z0-9_-]{20,}$/.test(key))
      throw Error("Invalid model credential");
    cached = { version, key, until: Date.now() + 300000 };
    return key;
  };
}

export function liveModel(
  db: Firestore,
  readKey: (v: string) => Promise<string>,
) {
  async function settings() {
    const snapshot = await db.doc(path).get();
    return snapshot.exists ? control.parse(snapshot.data()) : undefined;
  }
  const agent: Agent = async (turn) => {
    let gate;
    try {
      gate = await settings();
    } catch {
      return genie({ ...turn, rulesOnly: true });
    }
    if (gate?.phase !== "live") return genie(turn);
    const version = gate.version;
    // The planner sends the normalized food text alone. Keep obvious contact,
    // payment, address and credential strings on the local rules path.
    return withExtractor(async (text) => {
      if (
        Buffer.byteLength(text) > 512 ||
        /@|https?:|www\.|(?:\d[ .()+-]*){6}|\b(?:cvv2?|cvc2?|security code|card number|passcode|address|pata|gali|lane|avenue|sector|flat|apartment|house|road|street(?! food)|pin(?:code)?|otp|password|phone|mobile|deliver(?:y)? (?:at|to)|sk-\w+)\b/i.test(
          text,
        )
      )
        throw Error("Local extraction required");
      const key = await readKey(version);
      if (!(await reserveAttempt(db, version)))
        throw Error("Local extraction required");
      return openAIExtractor(key, 1)(text, (event) => {
        console.info(
          JSON.stringify({
            event: "gpt-extraction",
            model: gptModel,
            ...event,
          }),
        );
      });
    })(turn);
  };
  async function status() {
    try {
      const gate = await settings();
      if (!gate || gate.phase === "disabled") return "disabled";
      if (
        gate.phase === "live" &&
        approval.parse((await db.doc(receipt).get()).data()).version !==
          gate.version
      )
        return "unavailable";
      await readKey(gate.version);
      return gate.phase;
    } catch {
      return "unavailable";
    }
  }
  return { agent, status };
}

// Called only after Store has initialized Firebase Admin. Tests, local
// development, the synthetic runner and an explicit rules override stay out.
export function productionModel() {
  const project = process.env.GOOGLE_CLOUD_PROJECT;
  if (
    process.env.K_SERVICE !== "twiggy-genie" ||
    !project ||
    process.env.STORE !== "firestore" ||
    !process.env.GENIE_MODEL?.startsWith("gemini-")
  )
    return;
  return liveModel(getFirestore(), secretReader(project));
}
