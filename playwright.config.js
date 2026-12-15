import { defineConfig } from "@playwright/test";
// Configurable port: lets the tests run alongside other local processes.
const port = Number(process.env.OUTKAST_E2E_PORT || 4175);
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${port}`,
    browserName: "chromium",
    headless: true,
    locale: "it-IT",
    serviceWorkers: "block",
    trace: "retain-on-failure",
    launchOptions: { executablePath: process.env.OUTKAST_E2E_BROWSER || undefined },
  },
  webServer: {
    command: `npm run build && OUTKAST_COUNT_INDEX=off npm run preview -- --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
  },
});
