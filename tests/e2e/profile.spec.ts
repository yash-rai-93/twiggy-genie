import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { origin, ports } from "./origins";

test.use({ baseURL: origin(ports.profile) });
test.beforeEach(() => test.setTimeout(45000));
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const click = (page: Page, name: string) => button(page, name).click();
const dialog = (page: Page) => page.getByRole("dialog");
const personal = "**/api/personalisation";
function credentials() {
  return { email: randomUUID() + "@example.com", password: randomUUID() };
}
async function authenticate(
  page: Page,
  login?: ReturnType<typeof credentials>,
) {
  const fields = login ?? credentials();
  await page.goto("/#/account");
  if (!login) await click(page, "Create an account");
  await page.getByLabel("Email").fill(fields.email);
  await page.getByLabel("Password").fill(fields.password);
  await click(page, login ? "Sign in" : "Create account");
  if (!login) await page.getByLabel("Display name").waitFor();
}
async function edit(page: Page) {
  await click(page, "Account");
  await click(page, "Edit profile");
  await page.getByLabel("Display name").waitFor();
}
async function fits(page: Page) {
  expect(
    await page.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll("dialog[open]"),
      ].every((el) => el.scrollWidth <= el.clientWidth),
    ),
  ).toBe(true);
}
test("signup, keyboard preferences, IST birthday, private edit and deletion preserve checkout", async ({
  page,
}) => {
  // Midnight on March 1 in India, still February 29 in UTC.
  await page.clock.setFixedTime(new Date("2024-02-29T18:35:00Z"));
  const patches: Record<string, unknown>[] = [];
  let exposed = false;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/personalisation")) {
      if (r.method() === "PATCH") patches.push(r.postDataJSON());
    } else if (r.postData()?.includes("GuestTestRiya")) exposed = true;
  });
  await authenticate(page);
  await fits(page);
  await page.getByLabel("Display name").fill("GuestTestRiya");
  await page.getByLabel("Birthday month").selectOption("3");
  await page.getByLabel("Birthday day").selectOption("1");
  const choice = button(page, "South Indian");
  await choice.focus();
  await page.keyboard.press("Space");
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  await click(page, "Spicy");
  await button(page, "Save profile").press("Enter");
  await expect(page.locator(".tg-greeting")).toHaveText(
    "Happy birthday, GuestTestRiya!",
  );
  expect(patches).toEqual([
    {
      expected_version: 0,
      onboarding: "completed",
      birthday: { month: 3, day: 1 },
      display_name: "GuestTestRiya",
      favourite_cuisines: ["South Indian"],
      spice: "spicy",
    },
  ]);
  await page.reload();
  await expect(page.locator(".tg-greeting")).toContainText("GuestTestRiya");
  await page.clock.setFixedTime(new Date());
  const composer = page.getByLabel("Message Genie");
  await composer.fill("order dosa");
  await composer.press("Enter");
  const approval = button(page, "Yes, place order");
  await expect(approval).toBeVisible();
  await edit(page);
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("Display name").fill("Sia");
  await click(page, "Save preferences");
  await expect(dialog(page)).toBeHidden();
  expect(patches[1]).toEqual({ expected_version: 1, display_name: "Sia" });
  await expect(approval).toBeVisible();
  await edit(page);
  await click(page, "Clear personal details");
  await click(page, "Save preferences");
  await expect(dialog(page)).toBeHidden();
  expect(patches[2]).toEqual({
    expected_version: 2,
    display_name: null,
    birthday: null,
    spice: null,
    favourite_cuisines: [],
  });
  await expect(approval).toBeVisible();
  expect(exposed).toBe(false);
  expect(
    await page.evaluate(() =>
      JSON.stringify([localStorage, sessionStorage]).includes("GuestTestRiya"),
    ),
  ).toBe(false);
  await page.reload();
  await edit(page);
  await expect(page.getByLabel("Display name")).toHaveValue("");
});

test("pending login invites without blocking and dismissal persists", async ({
  page,
}) => {
  const login = credentials();
  expect(
    (await page.request.post("/api/auth/signup", { data: login })).ok(),
  ).toBe(true);
  await authenticate(page, login);
  await expect(button(page, "Personalise your picks")).toBeVisible();
  await expect(dialog(page)).toBeHidden();
  await click(page, "Dismiss invitation");
  await expect(button(page, "Dismiss invitation")).toHaveCount(0);
  await page.reload();
  await edit(page);
  await expect(dialog(page)).toHaveAccessibleName("Your profile");
  await page.keyboard.press("Escape");
  await expect(button(page, "Personalise your picks")).toHaveCount(0);
});

test("failed saves keep the draft, conflict refreshes and a combined change requires confirmation", async ({
  page,
}) => {
  await authenticate(page);
  await page.getByLabel("Display name").fill("Test guest");
  await page.getByLabel("Birthday month").selectOption("2");
  await click(page, "Save profile");
  await expect(dialog(page).getByRole("alert")).toContainText("valid birthday");
  await page.getByLabel("Birthday day").selectOption("29");
  await page.route(
    personal,
    (route) => route.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  await click(page, "Save profile");
  await expect(dialog(page).getByRole("alert")).toContainText(
    "Couldn’t confirm",
  );
  await expect(page.getByLabel("Display name")).toHaveValue("Test guest");
  await page.evaluate(async () => {
    const response = await fetch("/api/cart", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: "Bearer " + sessionStorage.twiggy,
      },
      body: JSON.stringify({ dish_id: "D0001", quantity: 1 }),
    });
    if (!response.ok) throw Error("Unable to prepare changed cart");
  });
  await click(page, "Ordering");
  await page.getByLabel(/Default budget/).fill("700");
  await click(page, "Save profile");
  await click(page, "Reset and save");
  await expect(dialog(page).getByRole("alert")).toContainText(
    "changed elsewhere",
  );
  await expect(page.getByLabel("Display name")).toHaveValue("");
  await page.getByLabel("Display name").fill("Asha");
  await click(page, "Ordering");
  await page.getByLabel(/Default budget/).fill("750");
  await click(page, "Save profile");
  await fits(page);
  await expect(dialog(page)).toContainText("₹");
  await click(page, "Back to editing");
  await expect(page.getByLabel(/Default budget/)).toHaveValue("750");
  await click(page, "Save profile");
  await click(page, "Reset and save");
  await expect(page.locator(".tg-greeting")).toContainText("Asha");
  await edit(page);
  await click(page, "Ordering");
  await expect(page.getByLabel(/Default budget/)).toHaveValue("750");
});

test("registered invitation editor uses confirmed versioned ordering only", async ({
  page,
}) => {
  await authenticate(page);
  await page.getByLabel("Display name").fill("Private nickname");
  await click(page, "Save profile");
  await expect(dialog(page)).toBeHidden();
  let legacy = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/profile")) legacy++;
  });
  await page.goto("/#join=" + randomUUID() + "." + "x".repeat(43));
  await click(page, "Check preferences · Bengaluru");
  await expect(page.getByText(/Private nickname/)).toHaveCount(0);
  await page.getByLabel("Delivery city").selectOption("Pune");
  await click(page, "Save preferences");
  const patch = page.waitForRequest(
    (r) => r.url().endsWith("/api/personalisation") && r.method() === "PATCH",
  );
  await click(page, "Reset and save");
  expect((await patch).postDataJSON()).toMatchObject({
    expected_version: 1,
    ordering: {
      expected_cart_version: 0,
      confirm_reset: true,
      profile: { city: "Pune" },
    },
  });
  await expect(button(page, "Check preferences · Pune")).toBeVisible();
  await expect(page.getByLabel("Display name")).toHaveValue("");
  expect(legacy).toBe(0);
  await fits(page);
});

test("guest never fetches private settings and expiry removes a member draft", async ({
  page,
}) => {
  let reads = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/personalisation")) reads++;
  });
  await page.goto("/#/profile");
  await expect(dialog(page)).toHaveAccessibleName("My preferences");
  await expect(page.getByLabel("Delivery city")).toBeVisible();
  expect(reads).toBe(0);
  await authenticate(page);
  await page.getByLabel("Display name").fill("Private expired draft");
  await page.route(
    personal,
    (route) => route.fulfill({ status: 401, json: {} }),
    { times: 1 },
  );
  await click(page, "Save profile");
  await expect(page.getByRole("alert")).toContainText("session expired");
  await expect(page.getByLabel("Display name")).toHaveCount(0);
  await click(page, "Refresh to continue");
  await expect(dialog(page)).toHaveAccessibleName("My preferences");
  await expect(page.getByLabel("Delivery city")).toBeVisible();
  expect(reads).toBe(2);
});

test("a saved ordering change with a lost refresh recovers without a second write", async ({
  page,
}) => {
  await authenticate(page);
  await click(page, "Skip for now");
  await expect(dialog(page)).toBeHidden();
  await click(page, "Bengaluru");
  await page.getByLabel("Delivery city").selectOption("Mumbai");
  await click(page, "Save preferences");
  await page.route(
    "**/api/state",
    (r) => r.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  let writes = 0;
  page.on("request", (r) => {
    if (r.method() === "PATCH") writes++;
  });
  await click(page, "Reset and save");
  await expect(page.getByRole("alert")).toContainText("Refresh your cart");
  await click(page, "Refresh cart");
  await expect(page.getByLabel("Delivery city")).toHaveValue("Mumbai");
  await page.keyboard.press("Escape");
  await expect(button(page, "Mumbai")).toBeVisible();
  expect(writes).toBe(1);
});
