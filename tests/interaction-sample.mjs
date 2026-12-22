// Run after tests/screen-audit.mjs on the same local build.
import { chromium } from "@playwright/test";
import { existsSync } from "node:fs";
const browser = await chromium.launch({
  executablePath: existsSync("/usr/bin/chromium")
    ? "/usr/bin/chromium"
    : undefined,
});
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    await page.addInitScript(() => {
      window.interactions = [];
      window.shifts = 0;
      new PerformanceObserver((list) => {
        for (const event of list.getEntries())
          if (event.interactionId) window.interactions.push(event.duration);
      }).observe({ type: "event", durationThreshold: 16, buffered: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          if (!e.hadRecentInput) window.shifts += e.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto("http://127.0.0.1:3250");
    await page.getByText("See how it works").click();
    await page.getByText("Next step").click();
    await page.getByText("Next step").click();
    await page.getByRole("link", { name: "Start an order" }).click();
    await page.getByLabel("Message Genie").fill("order dosa");
    await page.getByLabel("Send message").click();
    await page.getByText("Yes, place order").waitFor();
    await page.waitForTimeout(500);
    console.log(
      width,
      await page.evaluate(() => ({
        maxEventMs: window.interactions.length
          ? Math.max(...window.interactions)
          : null,
        samples: window.interactions.length,
        layoutShift: window.shifts,
      })),
    );
    await page.close();
  }
} finally {
  await browser.close();
}
