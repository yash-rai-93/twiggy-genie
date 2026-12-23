import { test, expect, type Page } from "@playwright/test";
async function start(page: Page) {
  await page.getByRole("button", { name: "Dictate message" }).click();
  await page.getByLabel("Speech language").selectOption("hi-IN");
  await page.getByRole("button", { name: "Start listening" }).click();
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any;
    w.voiceLog = [];
    class Rec {
      onstart!: () => void;
      onend!: () => void;
      onresult!: (e: unknown) => void;
      start() {
        w.rec = this;
        this.onstart();
      }
      stop() {
        this.onend();
      }
      abort() {
        w.aborted = true;
      }
      hear(transcript: string) {
        this.onresult({
          results: [Object.assign([{ transcript }], { isFinal: false })],
        });
      }
    }
    Object.defineProperty(window, "SpeechRecognition", { value: Rec });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        speak: (s: SpeechSynthesisUtterance) => {
          w.voiceLog.push([s.text, s.lang]);
          w.playback = true;
        },
        cancel: () => {
          w.playback = false;
        },
      },
    });
  });
  await page.goto("/#/order");
});
test("Hindi review is editable, voice never sends a receipt ID and playback is interruptible", async ({
  page,
}) => {
  const bodies: unknown[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/api/chat")) bodies.push(req.postDataJSON());
  });
  await page.getByLabel("Read replies aloud").click();
  await start(page);
  expect(await page.evaluate(() => (window as any).rec.lang)).toBe("hi-IN");
  await page.evaluate(() =>
    (window as any).rec.hear("दो पाव भाजी तीन सौ के अंदर"),
  );
  await expect(page.locator(".voiceWords")).toHaveText(
    "दो पाव भाजी तीन सौ के अंदर",
  );
  await page.getByText("Stop & edit").click();
  const review = page.getByLabel("Check your request");
  await expect(review).toHaveValue("do pav bhaji 300 ke andar");
  await page.getByRole("button", { name: "₹300", exact: true }).click();
  await page.keyboard.type("250");
  await expect(review).toHaveValue("do pav bhaji 250 ke andar");
  await review.fill("cancel my order");
  await expect(page.getByText("Send to Genie")).toBeDisabled();
  expect(bodies).toEqual([]);
  await review.fill("do pav bhaji 300 ke andar");
  await page.getByText("Send to Genie").click();
  await expect(page.getByText("Yes, place order")).toBeEnabled();
  expect(bodies).toEqual([
    { message: "do pav bhaji 300 ke andar", source: "voice" },
  ]);
  await page.getByText("Stop audio").click();
  expect(await page.evaluate(() => (window as any).playback)).toBe(false);
  await page.getByText("Replay reply").click();
  expect(await page.evaluate(() => (window as any).voiceLog[1])).toEqual([
    expect.stringMatching(/2 × Pav Bhaji.*कुल \d+ रुपये/),
    "hi-IN",
  ]);
  await start(page);
  expect(await page.evaluate(() => (window as any).playback)).toBe(false);
  await page.evaluate(() => {
    const r = (window as any).rec;
    r.hear("हाँ");
    r.onend();
  });
  await expect(page.getByText("Send to Genie")).toBeDisabled();
  await review.fill("review cart");
  await page.getByText("Send to Genie").click();
  await expect(page.locator("article")).toHaveCount(2);
  expect(bodies[1]).toEqual({ message: "review cart", source: "voice" });
  await expect(page.locator(".order")).toHaveCount(0);
});
test("denial, late results and silence preserve the draft", async ({
  page,
}) => {
  const input = page.getByLabel("Message Genie");
  await input.fill("no dairy");
  await start(page);
  await page.evaluate(() => {
    const r = (window as any).rec;
    r.onerror({ error: "not-allowed" });
    r.hear("yes");
    r.onend();
  });
  await expect(page.getByRole("alert")).toContainText("Allow microphone");
  await page.getByRole("button", { name: "Try again" }).click();
  await page.evaluate(() => (window as any).rec.onend());
  await expect(page.getByRole("alert")).toContainText("didn’t catch");
  await page.getByRole("button", { name: "Try again" }).click();
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const r = (window as any).rec;
    r.hear("remove");
    r.onend();
  });
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("no dairy");
  await expect(page.locator("article")).toHaveCount(0);
});
