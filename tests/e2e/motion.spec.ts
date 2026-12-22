import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  // Observe even a short-lived animation without sleeps or slowing the app.
  await page.addInitScript(() => {
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof Element && node.matches(".flyingDish"))
            document.body.dataset.flew = "yes";
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("/#/order");
  await expect(page.locator(".kitchen")).toBeVisible();
});

test("cooking replay and cart feedback respect motion preference and preserve consent", async ({
  page,
}) => {
  const reduced = await page.evaluate(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const replay = page.getByRole("button", { name: /Replay Genie/ });
  const input = page.getByLabel("Message Genie");
  await input.fill("Dinner");
  if (reduced) {
    await expect(replay).toBeHidden();
    await expect(page.locator(".pot")).toHaveCSS("animation-name", "none");
  } else {
    await replay.press("Enter");
    await expect(page.locator(".pot")).toHaveCSS("animation-name", "flipPan");
    await expect(input).toHaveValue("Dinner");
  }
  await page.getByRole("button", { name: /Something spicy/ }).click();
  await page.locator(".offer button").first().click();
  await expect(
    page.getByRole("button", { name: "Yes, place order" }),
  ).toBeEnabled();
  await expect(page.locator("aside .badge")).toHaveText("1");
  expect(await page.evaluate(() => document.body.dataset.flew)).toBe(
    reduced ? undefined : "yes",
  );
  await expect(page.locator(".flyingDish")).toHaveCount(0);
  await expect(page.locator(".tracking")).toHaveCount(0);
  if (reduced)
    await expect(page.locator(".preview")).toHaveCSS("animation-name", "none");
});
test("a rejected add leaves the cart still and empty", async ({ page }) => {
  await page.getByRole("button", { name: /Something spicy/ }).click();
  const add = page.locator(".offer button").first();
  await expect(add).toBeEnabled();
  await page.route("**/api/chat", (route) =>
    route.fulfill({ status: 409, json: { error: "Menu changed" } }),
  );
  await add.click();
  await expect(page.locator("article").last()).toContainText("Menu changed");
  await expect(page.getByRole("button", { name: "New view" })).toBeEnabled();
  await expect(page.locator("aside .badge")).toHaveText("0");
  expect(await page.evaluate(() => document.body.dataset.flew)).toBeUndefined();
  await expect(page.locator(".preview")).toHaveCount(0);
});
