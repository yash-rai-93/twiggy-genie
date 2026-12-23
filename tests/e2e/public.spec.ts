import { test, expect } from "@playwright/test";
test("walkthrough, tiffin and evaluation are public and create no account", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/"))
      calls.push(r.method() + " " + new URL(r.url()).pathname);
  });
  await page.goto("/");
  await page.getByRole("button", { name: "See how it works" }).click();
  await page.getByText("Next step").click();
  await expect(page.locator(".ticket")).toContainText("old approval");
  await page.getByText("Next step").click();
  await expect(page.locator(".ticket")).toContainText("second confirmation");
  await page.locator("footer").getByText("How it works").click();
  await page.getByRole("button", { name: "Approval" }).click();
  await expect(page.getByText("place_order", { exact: true })).toBeVisible();
  await page.getByText("Explore the test results").click();
  const rows = page.locator(".measure");
  await expect(rows.locator("strong")).toHaveText([
    "Hosted retest",
    "Earlier hosted run",
    "Local rules",
  ]);
  await expect(rows.locator("b")).toHaveText(["36 / 40", "28 / 40", "36 / 40"]);
  await expect(page.getByText(/The retest used build/)).toContainText(
    "e4ad9ec",
  );
  await expect(page.getByText(/rules fallback/)).toContainText(
    "expected-model check failed",
  );
  await page.getByText("Hosted retest missed 4 cases").click();
  await expect(page.getByText(/Case IDs/).first()).toContainText(
    "15, 20, 29, 34",
  );
  await page.getByRole("button", { name: "Simulated orders" }).click();
  await expect(rows.first()).toContainText("17 / 40");
  await page.getByText("Chat p95", { exact: true }).click();
  await expect(rows.first()).toContainText("2,474 ms");
  await expect(rows.nth(1)).toContainText("2,632 ms");
  expect(
    await page.evaluate(() => document.body.scrollWidth <= innerWidth),
  ).toBe(true);
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Inside an order" }),
  ).toBeVisible();
  await page.goForward();
  await expect(page.getByText("Where it missed")).toBeVisible();
  expect(calls).toEqual([]);
  await page.getByText("Start an order").click();
  await expect(page.getByLabel("Message Genie")).toBeVisible();
  await expect
    .poll(() => calls.slice())
    .toEqual([
      "POST /api/auth/guest",
      "GET /api/state",
      "POST /api/suggestions",
    ]);
});
test("deep links and browser back preserve the draft without repeating checkout", async ({
  page,
}) => {
  await page.goto("/#/orders");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("No orders yet");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/order$/);
  await expect(dialog).toBeHidden();
  const draft = page.getByLabel("Message Genie");
  await draft.fill("spicy lunch");
  await expect(page.getByLabel("Send message")).toBeEnabled();
  await page.getByRole("button", { name: "Preferences" }).click();
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(draft).toHaveValue("spicy lunch");
  await page.goForward();
  await expect(dialog).toContainText("My preferences");
});
test("a startup failure allows deliberate recovery without creating another guest", async ({
  page,
}) => {
  let guests = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/auth/guest")) guests++;
  });
  await page.route(
    "**/api/state",
    (route) =>
      route.fulfill({ status: 503, json: { error: "Service unavailable" } }),
    { times: 1 },
  );
  await page.goto("/#/order");
  await expect(page.getByRole("alert")).toContainText("Service unavailable");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByLabel("Message Genie")).toBeEnabled();
  expect(guests).toBe(1);
});

test("navigation is reachable by keyboard and shows the active page", async ({
  page,
}) => {
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Navigation menu" });
  const links = page.getByRole("navigation");
  const home = links.getByRole("link", { name: "Home", exact: true });
  if ((page.viewportSize()?.width ?? 0) <= 880) {
    await menu.press("Enter");
    await expect(home).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(home).toBeFocused();
  }
  await links.getByRole("link", { name: "Evaluation" }).press("Enter");
  await expect(
    page.getByRole("heading", { name: "How Genie performed" }),
  ).toBeVisible();
  await expect(links.locator("[aria-current=page]")).toHaveText("Evaluation");
});
