import { test, expect } from "@playwright/test";
import { offerFor } from "../../packages/catalogue/index.ts";
const dish = offerFor("D0901", {
  city: "Bengaluru",
  diet: "veg",
  allergens: [],
  budget: 500,
});
test("rainy picks show reasons, refresh choices and use a versioned personal cart", async ({
  page,
}) => {
  let calls = 0;
  await page.route("**/api/suggestions", (route) => {
    calls++;
    return route.fulfill({
      json: {
        city: "Bengaluru",
        remaining: 500,
        offers: [
          dish,
          offerFor("D0905", {
            city: "Bengaluru",
            diet: "veg",
            allergens: [],
            budget: 500,
          }),
        ],
        weather: { condition: "rain", observed_at: Date.now() - 60000 },
        local_minutes: 1050,
      },
    });
  });
  await page.goto("/#/order");
  const menu = page.getByRole("region", { name: "Local suggestions" });
  await expect(menu).toContainText("Rainy day picks");
  await menu.getByText("Why this dish?").click();
  await expect(menu).toContainText("warm pick");
  await menu.getByText("Show others").click();
  await expect(menu).toContainText("Pani Puri");
  await menu.getByText("Show others").click();
  const cart = page.waitForRequest((r) => r.url().endsWith("/api/cart"));
  await menu.getByRole("button", { name: "Add Pav Bhaji to cart" }).click();
  expect((await cart).postDataJSON()).toMatchObject({
    quantity: 1,
    dish_id: "D0901",
    expected_version: 0,
  });
  await expect.poll(() => calls).toBe(2);
  await expect(page.locator("article")).toHaveCount(0);
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});
test("unavailable suggestions leave ordinary ordering intact", async ({
  page,
}) => {
  await page.route("**/api/suggestions", (route) =>
    route.fulfill({ status: 503, json: { error: "unavailable" } }),
  );
  await page.goto("/#/order");
  await expect(page.getByText(/Local picks are unavailable/)).toBeVisible();
  await expect(page.getByLabel("Message Genie")).toBeEditable();
});

test("disabled group ordering leaves the personal menu usable", async ({
  page,
}) => {
  const groupRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/groups"))
      groupRequests.push(request.method());
  });
  await page.route("**/api/state", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), groups_enabled: false },
    });
  });
  await page.goto("/#/order");
  const menu = page.getByRole("region", { name: "Local suggestions" });
  await expect(menu).toContainText("Local time");
  const entry = page.getByRole("button", { name: "Order together" });
  await expect(entry).toHaveCount(0);
  const cart = page.waitForResponse((r) => r.url().endsWith("/api/cart"));
  await menu.getByRole("button", { name: /^Add .* to cart$/ }).click();
  expect((await cart).ok()).toBe(true);
  await expect(page.locator(".cartpanel .badge").first()).toHaveText("1");
  await expect(page.getByLabel("Message Genie")).toBeEditable();
  await expect(entry).toHaveCount(0);
  expect(groupRequests).toEqual([]);
});
