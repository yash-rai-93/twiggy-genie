import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 20000,
  workers: 1,
  webServer: {
    command: "npm start",
    env: { PORT: "3131", GENIE_MODEL: "rules", STORE: "memory" },
    url: "http://127.0.0.1:3131/healthz",
    reuseExistingServer: false,
  },
  use: {
    baseURL: "http://127.0.0.1:3131",
    launchOptions: existsSync("/usr/bin/chromium")
      ? { executablePath: "/usr/bin/chromium" }
      : {},
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1366, height: 820 } } },
    {
      name: "tablet",
      use: {
        viewport: { width: 820, height: 1180 },
        hasTouch: true,
        isMobile: true,
        reducedMotion: "reduce",
      },
    },
    {
      name: "mobile",
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
