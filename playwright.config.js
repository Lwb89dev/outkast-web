import { defineConfig } from "@playwright/test";
// Porta configurabile: permette di eseguire i test in parallelo ad altri processi locali.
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
  },
  webServer: {
    command: `npm run build && npm run preview -- --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
  },
});
