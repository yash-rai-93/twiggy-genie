import { test, expect } from "@playwright/test";

test("related dishes show the difference, cost and quantity before checkout", async ({
  page,
  request,
}) => {
  const token = await (
    await request.post("/api/eval/token", {
      data: { city: "Delhi", diet: "nonveg", budget: 500 },
    })
  ).json();
  await page.addInitScript(
    (t) => sessionStorage.setItem("twiggy", t),
    token.token,
  );
  await page.goto("/#/order");
  const input = page.getByLabel("Message Genie");
  await input.fill("Chicken biryani for two");
  await page.getByLabel("Send message").click();
  const cards = page.locator(".related-offer");
  await expect(cards.first()).toContainText("2 × ₹");
  await expect(cards.first()).toContainText(/chicken/i);
  await expect(cards.first().locator(".match-note")).toBeVisible();
  await expect(
    page.getByRole("group", { name: "Refine alternatives" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(
    page.getByRole("button", { name: "Yes, place order" }),
  ).toHaveCount(0);
  const add = cards.nth(1).getByRole("button", { name: /Add / });
  await add.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Yes, place order" }),
  ).toBeVisible();
  const state = await (
    await request.get("/api/state", {
      headers: { authorization: "Bearer " + token.token },
    })
  ).json();
  expect(state.cart.items[0].quantity).toBe(2);
  expect(state.orders).toHaveLength(0);
});
test("another tab cannot change a card’s promised quantity", async ({
  request,
}) => {
  const token = await (
    await request.post("/api/eval/token", {
      data: { city: "Delhi", diet: "nonveg", budget: 800 },
    })
  ).json();
  const headers = { authorization: "Bearer " + token.token };
  async function say(message: string, offer_list_id?: string) {
    const res = await request.post("/api/chat", {
      headers,
      data: { message, offer_list_id },
    });
    return JSON.parse((await res.text()).split("event: reply\ndata: ")[1]);
  }
  const first = await say("chicken biryani for two");
  const next = await say("chicken biryani for one");
  expect(next.offer_list_id).not.toBe(first.offer_list_id);
  expect(next.offer_quantity).toBe(1);
  const reply = await say("Add " + first.offers[0].id, first.offer_list_id);
  expect(reply.kind).toBe("ask");
  expect(
    (await (await request.get("/api/state", { headers })).json()).cart.items,
  ).toEqual([]);
});
