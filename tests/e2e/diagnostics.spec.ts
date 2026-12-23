import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
test("the public audit separates strict misses and recovery with filterable keyboard controls", async ({
  page,
  isMobile,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/"))
      requests.push(r.method());
  });
  if (isMobile && (page.viewportSize()?.width ?? 0) < 500)
    await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/#/results");
  await expect(page.locator(".ev-summary")).toContainText("36 / 40");
  await page.getByRole("link", { name: /Inspect the four misses/ }).click();
  await expect(page.locator(".ev-score")).toContainText("36 / 40");
  const filter = page.getByLabel("Filter cases"),
    input = page.getByLabel("Search cases");
  const buttons = page
    .getByRole("group", { name: "Recorded cases" })
    .getByRole("button");
  await expect(buttons).toHaveCount(40);
  await filter.selectOption({ label: "Missed" });
  await expect(buttons).toHaveCount(4);
  await input.fill("dessert");
  await expect(buttons).toHaveCount(2);
  await buttons.last().press("Enter");
  await expect(page.locator(".st-case")).toContainText("Hyderabad");
  await expect(page.locator(".st-case blockquote")).toContainText("desserts");
  await page.locator(".st-case summary").press("Enter");
  await expect(page.locator(".st-case dl")).toBeVisible();
  await input.fill("unknownzz");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await filter.selectOption({ label: "Alternative" });
  await expect(buttons).toHaveCount(2);
  await expect(page.locator(".ev-offer").first()).toContainText(/chicken/i);
  await expect(page.getByText("4 / 4 recovered")).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        Array.from(
          document.querySelectorAll(
            ".ev-controls input, .ev-controls select,.st-grid button,.ev-list button",
          ),
        ).every((e) => e.getBoundingClientRect().right <= innerWidth),
    ),
  ).toBe(true);
  const [d] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download offline JSON" }).click(),
  ]);
  expect(JSON.parse(readFileSync(await d.path(), "utf8")).cases).toHaveLength(
    40,
  );
  expect(requests).toEqual([]);
});
