// Run after npm run build. Always uses a fresh local sandbox and simulated orders.
import { chromium } from "@playwright/test";
import { once } from "node:events";
import assert from "node:assert/strict";
import {
  existsSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { gzipSync } from "node:zlib";
for (const key of [
  "FIRESTORE_EMULATOR_HOST",
  "FIREBASE_AUTH_EMULATOR_HOST",
  "REDIS_HOST",
  "K_SERVICE",
  "EVAL_URL",
])
  delete process.env[key];
Object.assign(process.env, {
  STORE: "memory",
  GENIE_MODEL: "rules",
  GENIE_RANKING: "weighted",
  NODE_ENV: "test",
});
const { createApp } = await import("../apps/server/app.ts");
const { genie } = await import("../packages/agent/index.ts");
const server = createApp(undefined, genie).listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port;
const folder = "results/browser";
mkdirSync(folder, { recursive: true });
const files = "apps/web/dist/assets";
const bundles = readdirSync(files)
  .filter((p) => /\.(js|css)$/.test(p))
  .map((name) => {
    const bytes = readFileSync(files + "/" + name);
    return { name, bytes: bytes.length, gzip: gzipSync(bytes).length };
  });
let browser;
const runs = [];
try {
  browser = await chromium.launch({
    executablePath: existsSync("/usr/bin/chromium")
      ? "/usr/bin/chromium"
      : undefined,
  });
  for (const [width, height] of [
    [1366, 820],
    [820, 1180],
    [390, 844],
    [320, 640],
  ]) {
    for (let iteration = 0; iteration < 3; iteration++) {
      const context = await browser.newContext({
        viewport: { width, height },
        reducedMotion: "reduce",
        serviceWorkers: "block",
      });
      const page = await context.newPage();
      const calls = { guest: 0, state: 0, chat: 0 };
      page.on("request", (request) => {
        const path = new URL(request.url()).pathname;
        if (path === "/api/auth/guest") calls.guest++;
        if (path === "/api/chat") calls.chat++;
        if (path === "/api/state") calls.state++;
      });
      const ready = page.waitForResponse(
        (r) => r.url() === url + "/api/state" && r.ok(),
      );
      await page.goto(url + "/#/order");
      await ready;
      const box = page.getByLabel("Message Genie");
      await box.waitFor();
      await page.evaluate(() => document.fonts.ready);
      const readyMs = await page.evaluate(() => Math.round(performance.now()));
      if (!iteration)
        await page.screenshot({
          path: folder + "/" + width + "-home.png",
          animations: "disabled",
        });
      const readyCount = { ...calls };
      const started = performance.now();
      await box.fill("order dosa");
      await box.press("Enter");
      const confirm = page.getByRole("button", { name: "Yes, place order" });
      await confirm.waitFor();
      const previewMs = Math.round(performance.now() - started);
      await page.getByRole("button", { name: "New view" }).waitFor();
      await page.waitForFunction(
        () => !document.querySelector("textarea")?.disabled,
      );
      await confirm.scrollIntoViewIfNeeded();
      const layout = await confirm.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return {
          overflow: document.documentElement.scrollWidth - innerWidth,
          reachable: el.contains(
            document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            ),
          ),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      });
      if (!iteration)
        await page.screenshot({
          path: folder + "/" + width + "-preview.png",
          animations: "disabled",
        });
      assert.equal(calls.chat, 1);
      assert.equal(calls.guest, 1);
      runs.push({
        width,
        height,
        iteration,
        readyMs,
        previewMs,
        readyCount,
        calls,
        layout,
      });
      await context.close();
    }
  }
  writeFileSync(
    folder + "/measurements.json",
    JSON.stringify(
      { chromium: browser.version(), node: process.version, bundles, runs },
      null,
      2,
    ) + "\n",
  );
  console.log(
    "Saved",
    runs.length,
    "local measurements and eight synthetic screenshots",
  );
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
