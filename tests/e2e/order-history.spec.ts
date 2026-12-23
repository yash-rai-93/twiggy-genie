import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Order } from "../../packages/contracts/index.ts";

const placedAt = 1_700_000_000_000;
function row(name: string): Order {
  return {
    order_id: randomUUID(),
    placed_at: placedAt,
    status: "DELIVERED",
    address: "Bengaluru",
    version: 1,
    total: 114,
    eta_minutes: 25,
    items: [
      {
        id: "D0001",
        restaurant_id: "R001",
        name: "Dosa",
        price: 114,
        veg_type: "veg",
        jain_friendly: false,
        spice_level: 1,
        allergens: [],
        prep_minutes: 10,
        rating: 4,
        eta_minutes: 25,
        eligible: true,
        restaurant_name: name,
        cuisine: "South Indian",
        quantity: 1,
      },
    ],
  };
}
const pattern = "**/api/orders?*";

test("appends pages, retains visible orders after a failed request and stops at the last page", async ({
  page,
}) => {
  const recent = row("Recent restaurant");
  const older = row("Older restaurant");
  const cursor = placedAt + "." + recent.order_id;
  let attempts = 0;
  await page.route(pattern, async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (!query.has("cursor"))
      return route.fulfill({ json: { orders: [recent], next_cursor: cursor } });
    expect(query.get("cursor")).toBe(cursor);
    if (++attempts === 1)
      return route.fulfill({ status: 503, json: { error: "Try again" } });
    return route.fulfill({
      json: { orders: [recent, older], next_cursor: null },
    });
  });
  await page.goto("/#/orders");
  const dialog = page.getByRole("dialog", { name: "My orders" });
  await dialog.getByRole("button", { name: "Load more" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Couldn’t load");
  await expect(dialog.getByText("Recent restaurant")).toBeVisible();
  await dialog.getByRole("button", { name: "Retry" }).click();
  await expect(dialog.getByText("Older restaurant")).toBeVisible();
  await expect(dialog.getByText("Recent restaurant")).toHaveCount(1);
  await expect(dialog.getByRole("button", { name: "Load more" })).toHaveCount(
    0,
  );
});

test("retries the first page after an invalid cursor and a failed refresh", async ({
  page,
}) => {
  const original = row("Original restaurant");
  const latest = row("Refreshed restaurant");
  const cursor = placedAt + "." + original.order_id;
  const cursors: (string | null)[] = [];
  await page.route(pattern, (route) => {
    cursors.push(new URL(route.request().url()).searchParams.get("cursor"));
    switch (cursors.length) {
      case 1:
        return route.fulfill({
          json: { orders: [original], next_cursor: cursor },
        });
      case 2:
        return route.fulfill({
          status: 400,
          json: { error: "Invalid order cursor" },
        });
      case 3:
        return route.fulfill({ status: 503, json: { error: "Try again" } });
      default:
        return route.fulfill({ json: { orders: [latest], next_cursor: null } });
    }
  });
  await page.goto("/#/orders");
  const dialog = page.getByRole("dialog", { name: "My orders" });
  await dialog.getByRole("button", { name: "Load more" }).click();
  await dialog.getByRole("button", { name: "Refresh orders" }).click();
  await expect(dialog.getByText("Original restaurant")).toBeVisible();
  await dialog.getByRole("button", { name: "Retry" }).click();
  await expect(dialog.getByText("Refreshed restaurant")).toBeVisible();
  await expect(dialog.getByText("Original restaurant")).toHaveCount(0);
  expect(cursors).toEqual([null, cursor, null, null]);
});

test("keeps the state fallback when the pagination endpoint is unavailable", async ({
  page,
}) => {
  await page.route("**/api/state", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        orders: [row("Snapshot restaurant")],
      },
    });
  });
  await page.route(pattern, (route) =>
    route.fulfill({ status: 404, body: "Not found" }),
  );
  await page.goto("/#/orders");
  const dialog = page.getByRole("dialog", { name: "My orders" });
  await expect(dialog.getByText("Snapshot restaurant")).toBeVisible();
  await expect(dialog.getByText("Up to 10 recent orders")).toBeVisible();
  await expect(dialog.getByText("Loading orders…")).toBeHidden();
  await expect(dialog.getByRole("button", { name: "Load more" })).toHaveCount(
    0,
  );
});

test("a late page from a guest cannot appear in the signed-in account", async ({
  page,
}) => {
  const original = row("Guest restaurant");
  const late = row("Late private restaurant");
  const cursor = placedAt + "." + original.order_id;
  let guest = "";
  let started!: () => void;
  const waiting = new Promise<void>((resolve) => {
    started = resolve;
  });
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(pattern, async (route) => {
    const bearer = route.request().headers().authorization;
    if (!guest) guest = bearer;
    if (bearer !== guest)
      return route.fulfill({
        json: { orders: [row("Member restaurant")], next_cursor: null },
      });
    if (!new URL(route.request().url()).searchParams.has("cursor"))
      return route.fulfill({
        json: { orders: [original], next_cursor: cursor },
      });
    started();
    await held;
    await route
      .fulfill({ json: { orders: [late], next_cursor: null } })
      .catch(() => {});
  });
  try {
    await page.goto("/#/orders");
    const dialog = page.getByRole("dialog", { name: "My orders" });
    await dialog.getByRole("button", { name: "Load more" }).click();
    await waiting;
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Account", exact: true }).click();
    await page.getByText("Create an account").click();
    await page.getByLabel("Email").fill(randomUUID() + "@example.com");
    await page.getByLabel("Password").fill(randomUUID());
    await page.getByRole("button", { name: "Create account" }).click();
    await page.getByRole("button", { name: "Skip for now" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.getByRole("button", { name: "Orders", exact: true }).click();
    await expect(dialog.getByText("Member restaurant")).toBeVisible();
    release();
    await expect(
      dialog.getByText(/Guest restaurant|Late private restaurant/),
    ).toHaveCount(0);
  } finally {
    release();
  }
});
