import { test, expect, type Page } from "@playwright/test";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function sizes(page: Page) {
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        [
          ...document.querySelectorAll(
            ".studio input, .studio button, .studio textarea, .studio select",
          ),
        ].every((el) => el.getBoundingClientRect().right <= innerWidth + 1),
    ),
  ).toBe(true);
}
test("typed Hinglish meal quotes first, adds all once, preserves separate checkout", async ({
  page,
}) => {
  const mutations: string[] = [];
  page.on("request", (r) => {
    if (/\/api\/(cart|chat)/.test(r.url())) mutations.push(r.url());
  });
  await page.goto("/#/order");
  await page
    .getByLabel("Message Genie")
    .fill("do pav bhaji aur ek pani puri 500 ke andar");
  await page.getByLabel("Send message").click();
  const ticket = page.locator(".st-ticket");
  await expect(ticket).toContainText("₹224 left of ₹500");
  await expect(ticket).toContainText("Urban Junction 109");
  await expect(ticket.locator(".st-line")).toHaveCount(2);
  await sizes(page);
  await button(page, "Review meal").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("h1")).toHaveText("Review your meal.");
  expect(mutations).toHaveLength(0);
  await button(page, "Add 3 to cart · ₹276").click();
  await expect(page.getByRole("status")).toContainText("3 portions added");
  expect(mutations).toHaveLength(1);
  await page.getByRole("link", { name: "Review cart" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("₹276");
  await expect(dialog).toContainText("Meal limits");
  await expect(dialog).toContainText("Pani Puri");
});
test("time marker follows consent, substitute keeps the limit and stale writes do not retry", async ({
  page,
}) => {
  let writes = 0;
  await page.route("**/api/cart/meal", async (r) => {
    writes++;
    await r.fulfill({ status: 409, json: { error: "Stale quote" } });
  });
  await page.goto("/#/compare");
  await button(page, "Compare meals").click();
  const marker = page.locator(".st-meter i").first();
  await expect(page.locator(".st-meter")).toContainText("30 min limit");
  const before = await marker.getAttribute("style");
  await expect(page.locator(".st-meter")).toContainText("25 min");
  await sizes(page);
  const reduced = await page.evaluate(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  expect(
    await marker.evaluate(
      (e) => getComputedStyle(e).transitionDuration === "0s",
    ),
  ).toBe(reduced);
  await button(page, "Allow 31 min").click();
  await expect(page.locator(".st-meter")).toContainText("31 min limit");
  expect(await marker.getAttribute("style")).not.toBe(before);
  await button(page, "Back").click();
  await button(page, "Choose Pani Puri").click();
  await expect(page.locator(".st-meter")).toContainText("30 min limit");
  await expect(page.locator(".st-ticket")).toContainText("25 min");
  expect(writes).toBe(0);
  await button(page, "Add 2 to cart · ₹184").click();
  await expect(page.getByRole("alert")).toContainText(
    "Check your current cart",
  );
  expect(writes).toBe(1);
  await expect(page.locator("textarea")).toHaveValue(/Two pav bhaji/);
});
test("diner edits and an unsupported restriction never silently drop a line", async ({
  page,
}) => {
  await page.goto("/#/plan");
  await page.locator("textarea").fill("two pav bhaji without sesame");
  await button(page, "Add a diner").click();
  await page.getByLabel("Dish & quantity").fill("one pani puri");
  await button(page, "peanut").click();
  await button(page, "Find my meal").click();
  await expect(page.getByRole("alert")).toContainText("can’t verify");
  await page.locator("textarea").fill("two pav bhaji");
  await button(page, "Find my meal").click();
  await expect(page.locator(".st-ticket")).toContainText("Guest 1");
  await expect(page.locator(".st-ticket")).toContainText("Avoid peanut");
  await button(page, "Edit").click();
  await page.getByLabel("Dish & quantity").fill("missing side");
  await button(page, "Find my meal").click();
  await expect(page.locator("h1")).toHaveText("No complete match.");
  await expect(button(page, "Review meal")).toHaveCount(0);
});
test("MCP discovery, search and menu use the SDK, replay has no running tools", async ({
  page,
}) => {
  const paths: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) paths.push(new URL(r.url()).pathname);
  });
  await page.goto("/#/replay");
  await button(page, "Case 2, passed").click();
  await expect(page.locator(".st-case")).toContainText("₹270");
  await button(page, "Case 15, missed").click();
  await expect(page.locator(".st-case")).toContainText("no matching cart");
  expect(paths).toEqual([]);
  await sizes(page);
  await page.getByRole("link", { name: "MCP tools", exact: true }).click();
  await button(page, "Run tool").click();
  await expect(page.locator(".st-results")).toContainText("3 results");
  await page.locator(".st-results button").first().click();
  await expect(page.locator(".st-results")).toContainText("Pav Bhaji");
  await page.getByLabel("MCP operation").selectOption("list");
  await button(page, "Run tool").click();
  await expect(page.locator(".st-results")).toContainText("8 results");
  await page.locator("summary").click();
  await expect(page.locator("pre")).toContainText("tools/list");
  await expect(page.locator("pre")).not.toContainText("Bearer ");
  await sizes(page);
  expect(paths).toEqual([
    "/api/auth/guest",
    ...Array(3).fill("/api/playground/run"),
  ]);
  await page.route("**/api/playground/run", (r) =>
    r.fulfill({ status: 503, json: { error: "MCP unavailable" } }),
  );
  await button(page, "Run again").click();
  await expect(page.getByRole("alert")).toContainText("MCP unavailable");
  await expect(page.locator(".st-results")).toHaveCount(0);
});
test("narrow screens support budget consent and viable alternatives without overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 650 });
  await page.goto("/#/compare");
  await page.locator("textarea").fill("2 pav bhaji within ₹150");
  await button(page, "Compare meals").click();
  await button(page, "Allow ₹184").click();
  await expect(page.locator(".st-note")).toContainText("₹184");
  await sizes(page);
  await button(page, "Back").click();
  await button(page, "Edit").click();
  await button(page, "Dosa picks").click();
  await button(page, "Compare meals").click();
  await expect(page.locator(".st-ticket")).toContainText("Masala Dosa");
  await expect(page.locator(".st-chips")).toContainText("Fastest");
  await sizes(page);
});
