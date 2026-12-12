import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { isolatedClient } from "./helpers/client.js";

test("Home downloads only its entry code and Latin fonts before opening optional features", async ({ page }) => {
  const scripts = [];
  page.on("request", (request) => {
    if (request.resourceType() === "script") scripts.push(request.url());
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const { errors } = await isolatedClient(page);
  expect(scripts.some((url) => /social-pages-|remote-signer-|login-dialog-/.test(url))).toBe(false);
  const resources = await page.evaluate(() => performance.getEntriesByType("resource").map((entry) => ({
    path: new URL(entry.name).pathname,
    bytes: entry.decodedBodySize,
  })));
  const jsBytes = resources.filter((entry) => entry.path.endsWith(".js")).reduce((sum, entry) => sum + entry.bytes, 0);
  expect(jsBytes).toBeGreaterThan(0);
  expect(jsBytes).toBeLessThan(360_000);
  expect(resources.filter((entry) => entry.path.endsWith(".woff2")).every((entry) => entry.path.includes("latin"))).toBe(true);
  mkdirSync("artifacts", { recursive: true });
  writeFileSync("artifacts/performance-startup.json", JSON.stringify({ jsBytes, resources }, null, 2));

  await page.locator('.nav[data-view="articles"]').click();
  await expect(page.getByRole("button", { name: "Crea articolo", exact: true })).toBeVisible();
  expect(scripts.some((url) => url.includes("social-pages-"))).toBe(true);
  await page.locator("#remote-login").click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  expect(scripts.some((url) => url.includes("remote-signer-"))).toBe(true);
  expect(errors).toEqual([]);
});

test("a delayed social download cannot replace Home after navigating away", async ({ page }) => {
  const { errors } = await isolatedClient(page);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route(/\/assets\/social-pages-[^/]+\.js$/, async (route) => {
    await gate;
    await route.continue();
  });
  const requested = page.waitForRequest(/\/assets\/social-pages-[^/]+\.js$/);
  await page.locator('.nav[data-view="articles"]').click();
  await requested;
  await expect(page.locator("#content")).toHaveText("Caricamento…");
  await page.locator('.nav[data-view="global"]').click();
  const loaded = page.waitForResponse(/\/assets\/social-pages-[^/]+\.js$/);
  release();
  await loaded;
  await expect(page.locator("#feed .note")).toHaveCount(3);
  await expect(page.locator("#page-title")).toHaveText("Home");
  await page.locator('.nav[data-view="articles"]').click();
  await expect(page.getByRole("button", { name: "Crea articolo", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
