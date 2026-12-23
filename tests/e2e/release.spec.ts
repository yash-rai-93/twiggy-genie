import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  const ready = page.waitForResponse(
    (r) => r.url().endsWith("/api/state") && r.ok(),
  );
  await page.goto("/#/order");
  await ready;
  await expect(page.getByLabel("Message Genie")).toBeEnabled();
});

test("keyboard opens named preferences, restores focus and persists the city", async ({
  page,
}) => {
  const prefs = page.getByRole("button", { name: "Preferences", exact: true });
  for (
    let i = 0;
    i < 35 && !(await prefs.evaluate((el) => document.activeElement === el));
    i++
  )
    await page.keyboard.press("Tab");
  await expect(prefs).toBeFocused();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "My preferences" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(prefs).toBeFocused();
  await page.keyboard.press("Enter");
  await sheet.getByLabel("Delivery city").selectOption("Pune");
  await sheet.getByRole("button", { name: "Save preferences" }).press("Enter");
  await expect(sheet).toBeHidden();
  await page.reload();
  await prefs.press("Enter");
  await expect(page.getByLabel("Delivery city")).toHaveValue("Pune");
});

test("a lost placement response reconciles once and shows one order", async ({
  page,
}) => {
  const box = page.getByLabel("Message Genie");
  await box.fill("order dosa");
  await box.press("Enter");
  const approve = page.getByRole("button", { name: "Yes, place order" });
  await expect(approve).toBeEnabled();
  let posts = 0;
  await page.route("**/api/chat", async (route) => {
    posts++;
    const committed = await route.fetch({ maxRetries: 0 });
    expect(await committed.text()).toContain('"kind":"placed"');
    await route.abort("failed");
  });
  const refreshed = page.waitForResponse(
    (r) => r.url().endsWith("/api/state") && r.ok(),
  );
  await approve.press("Enter");
  const state = await (await refreshed).json();
  expect(state.orders).toHaveLength(1);
  expect(state.cart.items).toHaveLength(0);
  await expect(approve).toHaveCount(0);
  await page.getByRole("button", { name: "Orders", exact: true }).click();
  await expect(page.getByRole("dialog").locator(".order")).toHaveCount(1);
  expect(posts).toBe(1);
});

test("an offline chat is announced and reconnect does not replay the message", async ({
  page,
  context,
}) => {
  const box = page.getByLabel("Message Genie");
  let posts = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/chat")) posts++;
  });
  await context.setOffline(true);
  await box.fill("order dosa");
  await box.press("Enter");
  await expect(page.locator('article [aria-live="polite"]')).toContainText(
    /failed|offline|connection|network/i,
  );
  await context.setOffline(false);
  await page.getByRole("button", { name: "Orders", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("No orders yet");
  expect(posts).toBe(1);
});

test("unavailable speech returns keyboard focus to the typed draft", async ({
  page,
}) => {
  await page.evaluate(() => {
    for (const key of ["SpeechRecognition", "webkitSpeechRecognition"])
      Object.defineProperty(window, key, { value: undefined });
  });
  const composer = page.getByLabel("Message Genie");
  await composer.fill("no dairy");
  const mic = page.getByRole("button", { name: "Dictate message" });
  await mic.press("Enter");
  await page.getByRole("button", { name: "Start listening" }).press("Enter");
  await expect(page.getByRole("alert")).toContainText("support dictation");
  await page.getByRole("button", { name: "Type instead" }).press("Enter");
  await expect(composer).toBeFocused();
  await mic.press("Enter");
  await page.getByRole("button", { name: "Close voice" }).click();
  await expect(composer).toBeFocused();
  await expect(composer).toHaveValue("no dairy");
});
