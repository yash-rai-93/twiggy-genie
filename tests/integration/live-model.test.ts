import { getApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { afterEach, expect, test, vi } from "vitest";
import {
  liveModel,
  productionModel,
  reserveAttempt,
} from "../../apps/server/live-model.ts";
import { Store } from "../../apps/server/store.ts";
import { gptModel, openAIExtractor } from "../../packages/agent/openai.ts";
import { createAccount, execute } from "../../packages/commerce/index.ts";
import { fixture, outputs, profile } from "../../packages/contracts/index.ts";
import type { Agent } from "../../apps/server/app.ts";
import type { z } from "zod";

const gate = { model: gptModel, phase: "live", version: "1" };
const receipt = { ...gate, phase: "passed" };
function stub(onCommit?: () => void) {
  const docs = new Map<string, unknown>([
    ["modelControl/gpt54", gate],
    ["modelSpend/gpt54-readiness-v1", receipt],
  ]);
  const db = {
    doc: (id: string) => ({
      id,
      get: async () => ({
        exists: docs.has(id),
        data: () => docs.get(id),
        get: (k: string) => (docs.get(id) as Record<string, unknown>)[k],
      }),
    }),
    runTransaction: async (run: (tx: unknown) => unknown) => {
      const value = await run({
        get: (doc: { get: () => unknown }) => doc.get(),
        set: (doc: { id: string }, data: unknown) => docs.set(doc.id, data),
      });
      onCommit?.();
      return value;
    },
  } as unknown as Firestore;
  return { docs, db };
}
async function run(
  agent: Agent,
  message = "dosa under 400",
  rulesOnly = false,
) {
  const account = createAccount(profile.parse(fixture));
  return (
    await agent({
      message,
      rulesOnly,
      profile: account.profile,
      orders: [],
      previous: {},
      emit: () => {},
      call: async (name, input) =>
        outputs[name].parse(execute(account, name, input)) as z.infer<
          (typeof outputs)[typeof name]
        >,
    })
  ).reply.usage?.model;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
test("only the pinned reviewed model can spend, no more than 200 reservations per UTC day", async () => {
  const { db, docs } = stub();
  expect(productionModel()).toBeUndefined();
  expect(await reserveAttempt(db, "2")).toBe(false);
  docs.set("modelSpend/gpt54-readiness-v1", { ...receipt, version: "3" });
  expect(await reserveAttempt(db, "1")).toBe(false);
  docs.set("modelSpend/gpt54-readiness-v1", receipt);
  for (let i = 0; i < 200; i++)
    expect(await reserveAttempt(db, "1")).toBe(true);
  expect(await reserveAttempt(db, "1")).toBe(false);
  const path = "modelSpend/gpt54-" + new Date().toISOString().slice(0, 10);
  expect(docs.get(path)).toEqual({
    attempts: 200,
    reserved_microusd: 5_000_000,
  });
  docs.set(path, { attempts: -1 });
  await expect(reserveAttempt(db, "1")).rejects.toThrow();
});
test("the shared $5 allowance rolls over at UTC midnight without deleting prior spend", async () => {
  const { db, docs } = stub();
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-12-31T23:59:59Z"));
    const previous = "modelSpend/gpt54-2026-12-31";
    docs.set(previous, { attempts: 200, reserved_microusd: 5_000_000 });
    expect(await reserveAttempt(db, "1")).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(await reserveAttempt(db, "1")).toBe(true);
    expect(docs.get("modelSpend/gpt54-2027-01-01")).toEqual({
      attempts: 1,
      reserved_microusd: 25_000,
    });
    expect(docs.get(previous)).toEqual({
      attempts: 200,
      reserved_microusd: 5_000_000,
    });
  } finally {
    vi.useRealTimers();
  }
});
test("a transaction finishing after midnight cannot spend yesterday's reservation today", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-12-31T23:59:59.999Z"));
    const { db, docs } = stub(() =>
      vi.setSystemTime(new Date("2027-01-01T00:00:00.019Z")),
    );
    const send = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
    vi.stubGlobal("fetch", send);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { agent } = liveModel(db, async () => "test-only");
    expect(await run(agent)).toBe("rules-fallback");
    expect(send).not.toHaveBeenCalled();
    expect(docs.get("modelSpend/gpt54-2026-12-31")).toEqual({
      attempts: 1,
      reserved_microusd: 25_000,
    });
    expect(docs.has("modelSpend/gpt54-2027-01-01")).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
test("staging checks secret access, live sends food text only and rolls back without retries", async () => {
  vi.stubEnv("GENIE_MODEL", "rules");
  const { docs, db } = stub();
  const read = vi.fn().mockResolvedValue("test-only");
  const { status, agent } = liveModel(db, read);
  const send = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", send);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const path = "modelControl/gpt54";
  docs.delete(path);
  expect(await status()).toBe("disabled");
  await run(agent);
  expect(read).not.toHaveBeenCalled();
  docs.set(path, { ...gate, phase: "staged" });
  read.mockRejectedValueOnce(Error("private detail"));
  expect(await status()).toBe("unavailable");
  expect(await status()).toBe("staged");
  await run(agent);
  docs.set(path, gate);
  expect(await status()).toBe("live");
  for (const text of [
    "dosa for me@example.org",
    "dosa to flat 301",
    "order dosa, my CVV is 000",
    "order dosa, deliver at 12 Sample Lane",
    "mujhe dosa bhejo, mera pata 12 Sample Gali hai",
    "phone 555 123 4567 order dosa",
    "dosa " + "a".repeat(513),
  ])
    await run(agent, text);
  await run(agent, "dosa", true);
  expect(send).not.toHaveBeenCalled();
  expect(await run(agent)).toBe("rules-fallback");
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(send.mock.calls[0][1].body)).toMatchObject({
    store: false,
    input: "dosa under 400",
    model: gptModel,
    max_output_tokens: 500,
  });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(
    /test-only|dosa|private detail/,
  );
  const hint = {
    query: "dosa",
    cuisine: null,
    diet: null,
    quantity: null,
    budget: 400,
    excluded: [],
    eta: null,
    spice: null,
    unsupportedAllergy: null,
  };
  send.mockResolvedValueOnce(
    Response.json({
      status: "completed",
      model: gptModel,
      output: [
        {
          type: "message",
          role: "assistant",
          status: "completed",
          content: [{ type: "output_text", text: JSON.stringify(hint) }],
        },
      ],
      usage: {
        input_tokens: 100,
        output_tokens: 35,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens_details: { reasoning_tokens: 0 },
      },
    }),
  );
  expect(await run(agent)).toBe(gptModel);
  docs.set(path, { ...gate, phase: "disabled" });
  await run(agent);
  docs.set(path, { ...gate, version: "latest" });
  expect(await status()).toBe("unavailable");
  await run(agent);
  docs.set(path, gate);
  docs.delete("modelSpend/gpt54-readiness-v1");
  expect(await status()).toBe("unavailable");
  await run(agent);
  expect(send).toHaveBeenCalledTimes(2);
});
test("even a fully escaped 512 byte message leaves headroom for schema overhead", async () => {
  const send = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
  vi.stubGlobal("fetch", send);
  await expect(
    openAIExtractor("mock", 1)("\0".repeat(512), () => {}),
  ).rejects.toThrow();
  expect(Buffer.byteLength(send.mock.calls[0][1].body)).toBeLessThan(5500);
});
test.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)(
  "concurrent replicas share the last reservation",
  async () => {
    new Store();
    const db = getFirestore();
    const path = db.doc("modelControl/gpt54");
    const check = db.doc("modelSpend/gpt54-readiness-v1");
    const counter = db.doc(
      "modelSpend/gpt54-" + new Date().toISOString().slice(0, 10),
    );
    try {
      vi.stubEnv("K_SERVICE", "twiggy-genie");
      vi.stubEnv("STORE", "firestore");
      vi.stubEnv("GOOGLE_CLOUD_PROJECT", "demo-twiggy");
      vi.stubEnv("GENIE_MODEL", "gemini-3.5-flash-lite");
      vi.spyOn(
        getApp().options.credential!,
        "getAccessToken",
      ).mockResolvedValue({ access_token: "demo", expires_in: 3600 });
      const send = vi.fn().mockResolvedValueOnce(
        Response.json({
          payload: {
            data: Buffer.from("sk-" + "x".repeat(40)).toString("base64"),
          },
        }),
      );
      vi.stubGlobal("fetch", send);
      await path.set({ ...gate, phase: "staged" });
      const model = productionModel()!;
      expect(await model.status()).toBe("staged");
      expect(send.mock.calls[0][0]).toBe(
        "https://secretmanager.googleapis.com/v1/projects/demo-twiggy/secrets/twiggy-gpt54/versions/1:access",
      );
      await path.set(gate);
      await check.set(receipt);
      expect(await model.status()).toBe("live");
      expect(send).toHaveBeenCalledTimes(1);
      await counter.set({ attempts: 199, reserved_microusd: 4_975_000 });
      expect(
        (
          await Promise.all([reserveAttempt(db, "1"), reserveAttempt(db, "1")])
        ).sort(),
      ).toEqual([false, true]);
      expect((await counter.get()).data()).toEqual({
        attempts: 200,
        reserved_microusd: 5_000_000,
      });
    } finally {
      await Promise.all([path.delete(), check.delete(), counter.delete()]);
    }
  },
  20000,
);
