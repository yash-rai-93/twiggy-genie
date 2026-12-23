import { test, expect, type Page } from "@playwright/test";
async function submit(page: Page, message: string) {
  const input = page.getByLabel("Message Genie");
  await input.fill(message);
  await input.press("Enter");
  await expect(page.getByRole("button", { name: "New view" })).toBeEnabled();
}
test.beforeEach(async ({ page }) => {
  const ready = page.waitForResponse((r) => r.url().endsWith("/api/state"));
  await page.goto("/#/order");
  await ready;
});
test("confirmation stays clear of the composer and live tracking announces acceptance", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(35000);
  if (isMobile && (page.viewportSize()?.width ?? 0) < 500)
    await page.setViewportSize({ width: 320, height: 650 });
  await submit(page, "show dosa under 350");
  await page.locator(".offer button").first().click();
  const yes = page.getByRole("button", { name: "Yes, place order" });
  await expect(yes).toBeEnabled();
  await expect(page.locator(".userline").last()).toContainText(/Add .*Dosa/i);
  await expect(page.locator(".agentline details").last()).toContainText(
    "preview_order",
  );
  // Verify geometry before Playwright can scroll the button into view.
  expect(
    await yes.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const composer = document
        .querySelector(".composerArea")!
        .getBoundingClientRect();
      return (
        box.bottom <= composer.top &&
        box.top >=
          document.querySelector("header")!.getBoundingClientRect().bottom &&
        el.contains(
          document.elementFromPoint(box.left + box.width / 2, box.bottom - 3),
        ) &&
        document.body.scrollWidth <= innerWidth
      );
    }),
  ).toBe(true);
  await yes.click();
  const order = page.locator("article").last().locator(".tracking");
  await expect(order).toContainText(/Order #[A-F0-9]{8}/);
  const rider = order.locator(".rider");
  await expect(rider).toHaveAttribute("style", /translateX\(0%\)/);
  await expect(order.getByRole("status")).toContainText("accepted", {
    timeout: 16000,
  });
  await expect(rider).toHaveAttribute("style", /translateX\(25%\)/);
  await page.getByRole("button", { name: "Orders", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "My orders" }).getByRole("status"),
  ).toContainText("accepted");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).not.toBeVisible();
});
test("an expired preview needs a fresh review", async ({ page }) => {
  await page.clock.install();
  await submit(page, "order dosa");
  const confirm = page.getByRole("button", { name: "Yes, place order" });
  await expect(confirm).toBeEnabled();
  await page.clock.fastForward(305000);
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Preview expired");
  // Return the client clock to the server's time before obtaining a new ID.
  await page.clock.setSystemTime(new Date());
  await page.getByRole("button", { name: "Review again" }).click();
  await expect(confirm).toBeEnabled();
  await expect(page.locator(".preview")).toHaveCount(2);
});
test("an emptied cart removes consent and re-review actions", async ({
  page,
  isMobile,
}) => {
  await submit(page, "order dosa");
  if (isMobile) await page.locator(".mobileCart").click();
  await page.getByRole("button", { name: /Decrease .*Dosa/ }).click();
  if (isMobile) await page.keyboard.press("Escape");
  await expect(page.getByRole("status")).toContainText("Cart changed");
  await expect(
    page.getByRole("button", { name: "Yes, place order" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review again" })).toHaveCount(
    0,
  );
});
test("dictated yes stays in review and leaves checkout manual", async ({
  page,
}) => {
  await submit(page, "order dosa");
  await page.evaluate(() => {
    class FakeSpeech {
      onresult!: (e: unknown) => void;
      onend!: () => void;
      start() {
        queueMicrotask(() => {
          this.onresult({ results: [[{ transcript: "yes" }]] });
          this.onend();
        });
      }
    }
    Object.defineProperty(window, "SpeechRecognition", { value: FakeSpeech });
  });
  await page.getByRole("button", { name: "Dictate message" }).click();
  await page.getByRole("button", { name: "Start listening" }).click();
  await expect(page.getByLabel("Check your request")).toHaveValue("yes");
  await expect(
    page.getByRole("button", { name: "Send to Genie" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Close voice" }).click();
  await expect(page.getByLabel("Message Genie")).toHaveValue("");
  await expect(page.locator("article")).toHaveCount(1);
  await page.getByRole("button", { name: "Orders", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("No orders yet");
});

test("an interrupted reply is announced and is never automatically replayed", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/chat", async (route) => {
    calls++;
    await route.fulfill({
      contentType: "text/event-stream",
      body: 'event: text\ndata: "Checking"\n\n',
    });
  });
  await submit(page, "order dosa");
  await expect(page.locator('article [aria-live="polite"]')).toContainText(
    "Connection interrupted",
  );
  await expect(page.locator(".preview")).toHaveCount(0);
  expect(calls).toBe(1);
});
