// Local sandbox only. Start with STORE=memory GENIE_MODEL=rules PORT=3250 npm start.
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: existsSync("/usr/bin/chromium")
    ? "/usr/bin/chromium"
    : undefined,
});
const failures = [],
  rows = [],
  dir = "results/screens";
mkdirSync(dir, { recursive: true });
try {
  for (const width of [375, 390, 768, 1024, 1440, 1920]) {
    const page = await browser.newPage({
      viewport: { width, height: width <= 390 ? 844 : 960 },
      reducedMotion: width === 390 ? "reduce" : "no-preference",
    });
    page.on("console", (m) => {
      if (m.type() === "error") failures.push(m.type());
    });
    page.on("pageerror", (e) => failures.push(e.name));
    page.on("response", (r) => {
      if (r.status() >= 400)
        failures.push([r.status(), new URL(r.url()).pathname]);
    });
    page.on("requestfailed", (r) => failures.push(new URL(r.url()).pathname));
    await page.addInitScript(() => {
      window.metrics = { lcp: 0, cls: 0 };
      new PerformanceObserver((events) => {
        for (const e of events.getEntries())
          window.metrics.lcp = Math.round(e.startTime);
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((events) => {
        for (const e of events.getEntries())
          if (!e.hadRecentInput) window.metrics.cls += e.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    for (const [route, selector] of Object.entries({
      home: ".hero",
      how: ".tiffin",
      results: ".measure",
      order: ".composer",
      profile: "dialog[open] select",
      orders: "dialog[open] .form",
      cart: "dialog[open] .cartpanel",
      account: "dialog[open] input",
      mcp: "dialog[open] .form",
    })) {
      if (route === "home") await page.goto("http://127.0.0.1:3250/");
      else await page.evaluate((route) => (location.hash = "/" + route), route);
      await page.locator(selector).first().waitFor({ timeout: 8000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(route === "home" ? 700 : 270);
      const row = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        innerOverflow: Array.from(
          document.querySelectorAll(
            "dialog[open],.sheet,.composer,header,.hero,.results,.assembly",
          ),
        ).some((el) => el.clientWidth + 1 < el.scrollWidth),
        ...window.metrics,
      }));
      if (row.overflow > 0 || row.innerOverflow)
        failures.push([width, route, row]);
      rows.push({ width, route, ...row });
      if (
        [390, 1440].includes(width) ||
        ["home", "how", "order", "results"].includes(route)
      )
        await page.screenshot({
          path: dir + "/" + route + width + ".png",
          fullPage: true,
        });
    }
    await page.close();
  }
  writeFileSync(
    dir + "/metrics.json",
    JSON.stringify({ rows, failures }, null, 2),
  );
  console.log(
    rows.filter((r) => r.route === "home"),
    failures,
  );
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
