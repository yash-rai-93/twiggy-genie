import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import { origin, ports } from "./tests/e2e/origins";
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 20000,
  workers: 1,
  webServer: Object.values(ports).map((port) => ({
    command: "npm start",
    env: { PORT: String(port), GENIE_MODEL: "rules", STORE: "memory" },
    url: origin(port) + "/healthz",
    reuseExistingServer: false,
  })),
  use: {
    launchOptions: existsSync("/usr/bin/chromium")
      ? { executablePath: "/usr/bin/chromium" }
      : {},
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        baseURL: origin(ports.desktop),
        viewport: { width: 1366, height: 820 },
      },
    },
    {
      name: "tablet",
      use: {
        baseURL: origin(ports.tablet),
        viewport: { width: 820, height: 1180 },
        hasTouch: true,
        isMobile: true,
        reducedMotion: "reduce",
      },
    },
    {
      name: "mobile",
      use: {
        baseURL: origin(ports.mobile),
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
