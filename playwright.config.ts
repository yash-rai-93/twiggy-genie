import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
// Each project starts 13 fresh contexts plus guest sessions after logout.
// Sharing one memory limiter can exhaust 30 guests/minute.
const origin = (port: number) => `http://127.0.0.1:${port}`;
const ports = { desktop: 3131, tablet: 3132, mobile: 3133 };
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
