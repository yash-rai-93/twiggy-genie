import type { z } from "zod";
import { afterEach, expect, test, vi } from "vitest";
import { parseRequest } from "../../packages/agent/interpret.ts";

const generate = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@google/genai")>()),
  GoogleGenAI: class {
    models = { generateContent: generate };
  },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  generate.mockReset();
});

test.each([
  ["₹300 ke andar kuch teekha veg mangwa do, peanuts nahi chahiye", ["peanut"]],
  ["comfort food, gluten-free please", ["gluten"]],
  ["quick breakfast, milk and soy free", ["dairy", "soy"]],
  ["doodh ke bina dosa", ["dairy"]],
  ["milk nahi aur soy nahi", ["dairy", "soy"]],
  ["milk aur soy se allergy hai", ["dairy", "soy"]],
  ["peanut and milk allergy", ["dairy", "peanut"]],
  [
    "i have allergies to soya, wheat and cashews",
    ["gluten", "soy", "tree_nut"],
  ],
  ["do not add peanuts or milk", ["dairy", "peanut"]],
  ["bina doodh aur anda", ["dairy", "egg"]],
  ["no dairy, soy, or shellfish under ₹400", ["dairy", "shellfish", "soy"]],
  ["no dairy and under ₹300", ["dairy"]],
  ["nut-free and milk-free", ["dairy", "peanut", "tree_nut"]],
  ["peanut / soy allergy", ["peanut", "soy"]],
  ["allergies: milk, peanuts", ["dairy", "peanut"]],
  ["show dairy-free lunch, within 30 minutes", ["dairy"]],
] as const)(
  "recognises the entire restriction list in %s",
  async (text, expected) => {
    vi.stubEnv("GENIE_MODEL", "rules");
    const { result } = await parseRequest(text);
    expect(result.excluded.sort()).toEqual(expected);
    expect(result.unsupportedAllergy).toBe(false);
  },
);

test.each([
  ["under 30 minutes within ₹300", 29, 300],
  ["less than 20 mins under ₹400", 19, 399],
  ["within 30 minutes under ₹300", 30, 299],
  ["in 15 minutes up to ₹200", 15, 200],
  ["30 min se kam, 400 ke andar", 29, 400],
] as const)(
  "separates delivery and money limits in %s",
  async (text, eta, budget) => {
    vi.stubEnv("GENIE_MODEL", "rules");
    expect((await parseRequest(text)).result).toMatchObject({ eta, budget });
  },
);

const request = "order two vegetarian dosas under ₹800 without peanuts";
const explicit = {
  query: "dosa",
  quantity: 2,
  diet: "veg",
  budget: 799,
  excluded: ["peanut"],
};
const validCall = {
  name: "food_constraints",
  args: { query: "pizza", budget: 5000, diet: "nonveg", quantity: 5 },
};

test.each([
  ["transport error", undefined],
  ["missing response", []],
  ["wrong operation", [{ ...validCall, name: "place_order" }]],
  ["multiple calls", [validCall, validCall]],
  [
    "extra action field",
    [{ ...validCall, args: { ...validCall.args, confirm: true } }],
  ],
  ["out of bounds", [{ ...validCall, args: { quantity: 120 } }]],
  ["unknown enum", [{ ...validCall, args: { excluded: ["kiwi"] } }]],
] as const)(
  "offline model fallback preserves explicit constraints on %s",
  async (_, functionCalls) => {
    vi.stubEnv("GENIE_MODEL", "mock");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    if (functionCalls) generate.mockResolvedValue({ functionCalls });
    else generate.mockRejectedValue(new Error("unavailable"));
    const { result, usage } = await parseRequest(request);
    expect(usage?.model).toBe("rules-fallback");
    expect(result).toMatchObject(explicit);
  },
);

test("a valid model hint cannot relax explicit constraints or omit a stated allergy", async () => {
  vi.stubEnv("GENIE_MODEL", "mock");
  generate.mockResolvedValue({
    functionCalls: [
      { ...validCall, args: { ...validCall.args, excluded: ["soy"] } },
    ],
    usageMetadata: {
      promptTokenCount: 42,
      candidatesTokenCount: 10,
      thoughtsTokenCount: 7,
    },
  });
  const { result, usage } = await parseRequest(request);
  expect(result).toMatchObject({
    ...explicit,
    excluded: expect.arrayContaining(["peanut", "soy"]),
  });
  expect(usage).toEqual({ model: "mock", input: 42, output: 17 });
});

test("only explicit changes can loosen a prior time or spend limit", async () => {
  vi.stubEnv("GENIE_MODEL", "mock");
  generate.mockResolvedValue({
    functionCalls: [
      { name: "food_constraints", args: { budget: 5000, eta: 120 } },
    ],
  });
  const prior = { budget: 350, eta: 29, excluded: [] };
  const followup = await parseRequest("a dosa please", prior);
  expect(followup.result).toMatchObject({ budget: 350, eta: 29 });
  const changed = await parseRequest("a dosa within ₹500 in 40 minutes", prior);
  expect(changed.result).toMatchObject({ budget: 500, eta: 40 });
});

test("a degraded counter takes the rules path before any model call", async () => {
  vi.stubEnv("GENIE_MODEL", "mock");
  const { usage, result } = await parseRequest(
    "order two dosas under ₹800 without peanuts",
    undefined,
    true,
  );
  expect(generate).not.toHaveBeenCalled();
  expect(usage?.model).toBe("rules-fallback");
  expect(result).toMatchObject({
    quantity: 2,
    budget: 799,
    excluded: ["peanut"],
  });
});

test.each([
  ["hello", { query: "dosa" }, "suggest"],
  ["order dosa", { quantity: 4 }, "ask"],
])(
  "model-only details cannot silently change a cart for %s",
  async (message, args, kind) => {
    vi.stubEnv("GENIE_MODEL", "mock");
    generate.mockResolvedValue({
      functionCalls: [{ name: "food_constraints", args }],
    });
    const { genie } = await import("../../packages/agent/index.ts");
    const { createAccount, execute, view } =
      await import("../../packages/commerce/index.ts");
    const { profile, fixture, outputs } =
      await import("../../packages/contracts/index.ts");
    const account = createAccount(profile.parse(fixture));
    const tools: string[] = [];
    const { reply } = await genie({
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
    expect(reply.kind).toBe(kind);
    expect(
      tools.every((t) => ["view_cart", "search_restaurants"].includes(t)),
    ).toBe(true);
    expect(view(account).items).toHaveLength(0);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][0].contents).toBe(message);
  },
);

test.each([
  "light breakfast",
  "a quick vegetarian meal",
  "tasty dinner",
  "something nice",
  "something spicy",
  "kuch khana",
  "desserts",
  "  ",
])("broad model words are not dish filters: %s", async (query) => {
  vi.stubEnv("GENIE_MODEL", "mock");
  generate.mockResolvedValue({
    functionCalls: [
      { name: "food_constraints", args: { query, excluded: ["peanut"] } },
    ],
  });
  const { result } = await parseRequest("suggest lunch under 300");
  expect(result.query).toBeUndefined();
  expect(result.excluded).toContain("peanut");
  expect(result.budget).toBe(299);
});
test.each(["Dosa", "Hot pot", "Veg Schezwan Noodles", "Unknown dumplings"])(
  "preserve a specific translated request for %s",
  async (query) => {
    vi.stubEnv("GENIE_MODEL", "mock");
    generate.mockResolvedValue({
      functionCalls: [{ name: "food_constraints", args: { query } }],
    });
    const result = await parseRequest("kuch alag");
    expect(result.result.query).toBe(query.toLowerCase());
    expect(result.inferredFood).toBe(true);
  },
);
