import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
async function type(page: Page, message: string) {
  await page.getByLabel("Message Genie").fill(message);
  await page.getByLabel("Send message").click();
  await expect(page.getByRole("button", { name: "New view" })).toBeEnabled();
}
test.beforeEach(async ({ page }) => {
  const ready = page.waitForResponse((r) => r.url().endsWith("/api/state"));
  await page.goto("/#/order");
  await ready;
  await expect(
    page.getByRole("heading", { name: /What are you/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
});
test("Hinglish, budget and explicit placement then cancellation", async ({
  page,
}) => {
  await type(
    page,
    "₹300 ke andar kuch spicy veg mangwa do, peanuts nahi chahiye aur 30 minute mein mil jaana chahiye",
  );
  await expect(page.locator(".preview").last()).toContainText("₹272");
  await type(page, "make it two");
  await expect(page.locator("article").last()).toContainText(
    "above your requested limit",
  );
  await type(page, "yes");
  await expect(page.locator("article").last()).toContainText(
    "no active preview",
  );
  await type(page, "Review cart");
  await page.getByRole("button", { name: "Yes, place order" }).click();
  await expect(page.locator("article").last()).toContainText("Order placed");
  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.locator("article").last()).toContainText("cancelled");
});
test("quick idea, menu selection and less spicy swap", async ({ page }) => {
  await page.getByRole("button", { name: /Something spicy/ }).click();
  await page.locator(".offer button").first().click();
  await expect(page.locator(".preview")).toContainText("Deliver to");
  await type(page, "swap it for something less spicy");
  await expect(
    page.locator("article").last().locator(".preview"),
  ).toContainText(/Spice [0-3]/);
  await page.getByRole("button", { name: "No thanks" }).click();
  await expect(page.locator("article").last()).toContainText("unchanged");
});
test("settings, large order and second confirmation", async ({ page }) => {
  await page.getByRole("button", { name: "Preferences", exact: true }).click();
  await page.getByLabel("Delivery city").selectOption("Pune");
  await page.getByLabel(/Default budget/).fill("4000");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await type(page, "order 10 kadai paneer");
  await page.getByRole("button", { name: "Yes, continue" }).click();
  await expect(page.locator("article").last()).toContainText("second check");
  await page.getByRole("button", { name: "Yes, place order" }).click();
  await expect(page.locator("article").last()).toContainText("Order placed");
});
test("registration, personal token and logout", async ({ page }) => {
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByText("Create an account").click();
  const email = randomUUID() + "@example.com";
  const password = randomUUID();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.getByLabel("Connect MCP").click();
  await page.getByText("Create personal token").click();
  await expect(page.getByText("Copy token")).toBeVisible();
  await page.getByLabel("Close").click();
  await page.getByRole("button", { name: "Account", exact: true }).click();
  const guest = page.waitForResponse(
    (r) => r.url().endsWith("/api/auth/guest") && r.ok(),
  );
  await page.getByText("Log out").click();
  await guest;
  await expect(page.getByRole("dialog")).not.toBeVisible();
  const account = page.getByRole("button", { name: "Account", exact: true });
  await account.click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await account.click();
  await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
});

test("a fresh view cannot confirm an unseen preview", async ({ page }) => {
  await type(page, "Order a dosa under 400");
  await expect(page.locator(".preview")).toBeVisible();
  await page.getByRole("button", { name: "New view" }).click();
  await type(page, "yes");
  await expect(page.locator("article").last()).toContainText(
    "no active preview",
  );
  await page.getByLabel("Orders", { exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("No orders yet");
});
