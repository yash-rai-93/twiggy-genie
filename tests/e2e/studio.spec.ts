import { randomUUID } from "node:crypto";
import { test, expect, type Page } from "@playwright/test";
import { origin, ports } from "./origins";

test.use({ baseURL: origin(ports.studio) });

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
  const cartLink = page
    .getByRole("navigation")
    .getByRole("link", { name: /View cart/ });
  const ticket = page.locator(".st-ticket");
  await expect(ticket).toContainText("₹224 left of ₹500");
  await expect(ticket).toContainText("Urban Junction 109");
  await expect(ticket.locator(".st-line")).toHaveCount(2);
  await expect(cartLink).toHaveAccessibleName("View cart");
  await sizes(page);
  await button(page, "Review meal").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("h1")).toHaveText("Review your meal.");
  expect(mutations).toHaveLength(0);
  await button(page, "Add 3 to cart · ₹276").click();
  await expect(page.getByRole("status")).toContainText("3 portions added");
  await expect(cartLink).toHaveAccessibleName("View cart ₹276");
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
  const statuses: string[] = [];
  page.on("response", (r) => {
    const path = new URL(r.url()).pathname;
    if (path === "/api/auth/guest" || path === "/api/playground/run")
      statuses.push(path + " " + r.status());
  });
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
  await expect(
    page.getByRole("heading", { name: "Try the MCP tools" }),
  ).toBeVisible();
  const run = button(page, "Run tool");
  await run.click();
  // Distinguish a missed click, a guest failure and an SDK failure without
  // logging request bodies, credentials or tool results.
  await expect
    .poll(
      async () => ({
        statuses: [...statuses],
        alert: await page.getByRole("alert").isVisible(),
        rendered: await page.locator(".st-results").isVisible(),
      }),
      { timeout: 10000 },
    )
    .toEqual({
      statuses: ["/api/auth/guest 200", "/api/playground/run 200"],
      alert: false,
      rendered: true,
    });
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

test("a complete quote that needs two changes requires review of both before one write", async ({
  page,
}) => {
  let writes = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/cart/meal")) writes++;
  });
  await page.goto("/#/compare");
  await page.locator("textarea").fill("two pav bhaji within ₹150 in 30 min");
  await button(page, "Compare meals").click();
  await expect(page.locator("h1")).toHaveText("Two limits would change.");
  const approve = button(page, "Allow ₹184 and 31 min");
  await approve.click();
  await expect(page.locator(".st-note")).toContainText("₹184 and 31 min");
  await button(page, "Back").click();
  await expect(page.locator(".st-meter")).toContainText("30 min limit");
  expect(writes).toBe(0);
  await approve.click();
  const committed = page.waitForResponse((r) =>
    r.url().endsWith("/api/cart/meal"),
  );
  await button(page, "Add 2 to cart · ₹184").click();
  const response = await committed;
  expect(response.request().postDataJSON().accepted_changes).toEqual([
    { field: "max_total_inr", from: 150, to: 184 },
    { field: "max_eta_minutes", from: 30, to: 31 },
  ]);
  await expect(page.getByRole("status")).toContainText("2 portions added");
  expect(writes).toBe(1);
});

for (const action of ["signup", "login"] as const) {
  test(
    "guest draft and late cart response are isolated after " + action,
    async ({ page }) => {
      const email = randomUUID() + "@example.com",
        password = randomUUID();
      if (action === "login") {
        const created = await page.request.post("/api/auth/signup", {
          data: { email, password },
        });
        expect(created.ok()).toBe(true);
        await created.dispose();
      }
      let quotes = 0;
      page.on("request", (r) => {
        if (r.url().endsWith("/api/meal-quotes")) quotes++;
      });
      await page.goto("/#/order");
      await page
        .getByLabel("Message Genie")
        .fill("two pav bhaji and one pani puri avoid peanuts");
      await page.getByLabel("Send message").click();
      await button(page, "Review meal").click();
      await expect(page.locator(".st-ticket")).toContainText("Avoid peanut");
      let hold!: () => void, release!: () => void;
      const held = new Promise<void>((resolve) => {
        hold = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/api/cart/meal", async (route) => {
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        hold();
        await gate;
        await route.fulfill({ response });
      });
      try {
        await button(page, "Add 3 to cart · ₹276").click();
        await held;
        await page.goto("/#/account");
        if (action === "signup")
          await page.getByText("Create an account").click();
        await page.getByLabel("Email").fill(email);
        await page.getByLabel("Password").fill(password);
        const ready = page.waitForResponse(
          (r) => r.url().endsWith("/api/state") && r.ok(),
        );
        await button(
          page,
          action === "signup" ? "Create account" : "Sign in",
        ).click();
        await ready;
        if (action === "signup") await button(page, "Skip for now").click();
        await page.getByLabel("Message Genie").waitFor();
        await page.goto("/#/plan");
        await expect(page.locator(".st-edit textarea")).toHaveValue(
          "Two pav bhaji and one pani puri, budget ₹500",
        );
        expect(quotes).toBe(1);
        await page.goto("/#/cart");
        const dialog = page.getByRole("dialog");
        await expect(dialog).toContainText("Your cart is empty");
        let refreshes = 0;
        await page.route("**/api/state", (r) => {
          refreshes++;
          return r.fulfill({
            status: 503,
            json: { error: "Refresh unavailable" },
          });
        });
        const reply = page.waitForResponse((r) =>
          r.url().endsWith("/api/cart/meal"),
        );
        release();
        await (await reply).finished();
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => resolve()),
              ),
            ),
        );
        await expect(dialog).toContainText("Your cart is empty");
        expect(refreshes).toBe(0);
        expect(quotes).toBe(1);
      } finally {
        release();
      }
    },
  );
}
