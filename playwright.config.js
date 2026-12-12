import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 30000,
  reporter: "list",
  use: {
    baseURL: "http://localhost:4175",
    browserName: "chromium",
    headless: true,
    locale: "it-IT",
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run build && npm run preview -- --port 4175 --strictPort",
    url: "http://localhost:4175",
    reuseExistingServer: false,
  },
});
