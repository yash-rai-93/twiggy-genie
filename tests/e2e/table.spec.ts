import { test, expect, type Page } from "@playwright/test";
async function seed(page: Page, quantity = 2) {
  await page.goto("/#/order");
  await page.getByLabel("Message Genie").waitFor();
  await page.evaluate(async (q) => {
    if (q > 3)
      await fetch("/api/profile", {
        method: "PUT",
        headers: {
          Authorization: "Bearer " + sessionStorage.twiggy,
          "content-type": "application/json",
        },
        body: JSON.stringify({ diet: "veg", city: "Bengaluru", budget: 4000 }),
      });
    const r = await fetch("/api/cart", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + sessionStorage.twiggy,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        dish_id: "D0901",
        quantity: q,
        mode: "add",
        expected_version: q > 3 ? 1 : 0,
      }),
    });
    if (!r.ok) throw Error("Fixture cart failed");
  }, quantity);
  await page.reload();
  await page.getByRole("button", { name: "Order together" }).first().click();
  await page.getByLabel("Display name").fill("Host");
  await page.getByRole("button", { name: "Create group order" }).click();
  await expect(
    page.getByRole("heading", { name: "Urban Co 37" }),
  ).toBeVisible();
}
test("friends join once, add only their own dishes and see a single host checkout", async ({
  page: host,
  browser,
  baseURL,
}) => {
  test.setTimeout(65000);
  const opts = { baseURL, viewport: host.viewportSize()! };
  const friend = await browser.newPage(opts),
    stranger = await browser.newPage(opts);
  try {
    await seed(host);
    await host.getByRole("button", { name: "Invite friend" }).click();
    const link = await host.getByLabel("Invitation link").inputValue();
    for (const page of [friend, stranger]) {
      await page.goto(link);
      await page.getByLabel("Display name").fill("Ananya");
      expect(await page.evaluate(() => location.hash)).toBe("#/group");
      await page.getByRole("button", { name: "Join as guest" }).click();
      if (page === friend)
        await expect(page.getByText("At the table")).toBeVisible();
      else
        await expect(page.getByRole("status")).toContainText(
          "no longer available",
        );
    }
    await expect(friend.getByLabel("Decrease Pav Bhaji")).toHaveCount(0);
    await friend
      .getByRole("button", { name: "Add Pani Puri ₹170", exact: true })
      .first()
      .click();
    await expect(friend.getByText("₹58 left of ₹500")).toBeVisible();
    await friend
      .getByRole("button", { name: "Increase Pani Puri", exact: true })
      .click();
    await expect(friend.getByRole("alert")).toContainText(/budget|limit/i);
    await expect(friend.getByText("₹58 left of ₹500")).toBeVisible();
    await expect(host.getByText("₹58 left of ₹500")).toBeVisible({
      timeout: 15000,
    });
    const search = host.getByRole("searchbox", {
      name: "Search this restaurant",
    });
    await search.fill("pani");
    await expect(search).toBeFocused();
    await friend.getByRole("button", { name: "Mark ready" }).click();
    await expect(host.getByRole("button", { name: "Lock table" })).toBeEnabled({
      timeout: 15000,
    });
    // The updated version must refresh the offers without replacing the input.
    await expect(search).toHaveValue("pani");
    await expect(search).toBeFocused();
    expect(
      await host.evaluate(() => document.body.scrollWidth <= innerWidth),
    ).toBe(true);
    await host.getByText("Lock table").click();
    await host.getByText("Review group order").click();
    await expect(host.getByText("Confirm ₹442")).toBeVisible();
    await expect(
      friend.getByText("The host is reviewing the order."),
    ).toBeVisible({ timeout: 14000 });
    await expect(friend.getByText(/Deliver to|Confirm ₹/)).toHaveCount(0);
    await host.getByText("Confirm ₹442").click();
    await expect(host.getByText(/Order placed ·/)).toBeVisible();
    await expect(friend.getByText(/Order placed ·/)).toBeVisible({
      timeout: 14000,
    });
    for (const page of [host, friend]) {
      const result = await page.evaluate(async () => {
        const response = await fetch("/api/state", {
          headers: { Authorization: "Bearer " + sessionStorage.twiggy },
        });
        const state = await response.json();
        return [state.cart.total, state.orders.map((o: any) => o.total)];
      });
      expect(result).toEqual(page === host ? [272, [442]] : [0, []]);
    }
  } finally {
    await friend.close();
    await stranger.close();
  }
});
test("reopening and reloading invalidate visible approval and large orders need two clicks", async ({
  page,
}) => {
  test.setTimeout(35000);
  await seed(page, 16);
  await page.getByText("Lock table").click();
  await page.getByText("Review group order").click();
  await expect(page.getByText("Continue ₹2176")).toBeVisible();
  await page.getByText("Reopen for edits").click();
  await expect(page.getByText("Continue ₹2176")).toHaveCount(0);
  await page.getByText("Lock table").click();
  await page.getByText("Review group order").click();
  await expect(page.getByText("Continue ₹2176")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Review group order")).toBeVisible();
  await expect(page.getByText("Continue ₹2176")).toHaveCount(0);
  await page.getByText("Review group order").click();
  await page.getByText("Continue ₹2176").click();
  await expect(page.getByText("Confirm ₹2176")).toBeVisible();
  await expect(page.getByText(/Order placed ·/)).toHaveCount(0);
  await page.getByText("Confirm ₹2176").click();
  await expect(page.getByText(/Order placed ·/)).toBeVisible();
});
