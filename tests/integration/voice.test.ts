import { test, expect } from "vitest";
import {
  reviewText,
  voiceWarning,
  speechSummary,
  corrections,
} from "../../apps/web/speech.ts";
import { parseRequest } from "../../packages/agent/interpret.ts";
import type { Reply } from "../../packages/contracts/index.ts";

test.each([
  ["Do pav bhaji, teen sau ke andar", 300],
  ["दो पाव भाजी तीन सौ रुपये के अंदर", 300],
  ["दो पाव भाजी ३०० के अंदर", 300],
  ["दो पावभाजी तीन हज़ार तक", 3000],
  ["two pav bhaji within three thousand", 3000],
])("reviewed request retains portions and cap for %s", async (raw, budget) => {
  const reviewed = reviewText(raw);
  expect(voiceWarning(reviewed)).toBe("");
  expect(corrections(reviewed).map((c) => c.label)).toEqual([
    "2 portions",
    "₹" + budget,
  ]);
  const { result } = await parseRequest(
    reviewed.toLowerCase(),
    undefined,
    true,
  );
  expect(result).toMatchObject({ quantity: 2, budget, query: "pav bhaji" });
});
test.each([
  "haan",
  "हाँ",
  "yes please",
  "cancel order",
  "confirm",
  "do ya teen dosa",
  "under 300 50",
  "दो डोसा अज्ञात",
  "one lakh",
  "two or three portions",
])("block %s pending correction", (s) =>
  expect(voiceWarning(reviewText(s))).toBeTruthy(),
);
test("preserve exclusion next to a quantity", async () => {
  const s = reviewText("दो डोसा मूंगफली नहीं चाहिए");
  expect((await parseRequest(s, undefined, true)).result.excluded).toContain(
    "peanut",
  );
});
test("preview narration leaves the address and confirmation private", () => {
  const reply = {
    kind: "preview",
    text: "private",
    preview: {
      items: [{ name: "Dosa", quantity: 2 }],
      total: 272,
      address: "private",
      confirmation_id: "private",
    },
  } as Reply;
  for (const lang of ["en-IN", "hi-IN"]) {
    const spoken = speechSummary(reply, lang);
    expect(spoken).not.toContain("private");
    expect(spoken).toContain("272");
  }
});
