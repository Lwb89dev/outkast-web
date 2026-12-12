// Relay settings: no four-relay ceiling, and a local ws:// relay only on explicit, loopback-only terms.
import { test, expect } from "@playwright/test";
import { richClient } from "./visual/rich-client.js";
import { goTo } from "./helpers/client.js";

test.use({ viewport: { width: 1440, height: 900 } });

const add = async (page, url, { confirm = false } = {}) => {
  await page.locator("#relay-input").fill(url);
  await page.locator("#relay-local-ok").setChecked(confirm);
  await page.locator("#relay-form button").first().click();
};

test("more than four relays can be added", async ({ page }) => {
  await richClient(page, { port: "", clock: false });
  await goTo(page, "relays");
  const start = await page.locator(".relay-row").count();
  for (let i = 1; i <= 5; i++) {
    await add(page, `wss://extra${i}.example.org`);
    await expect(page.locator(".relay-row")).toHaveCount(start + i);
  }
  await expect(page.locator("#toast")).not.toContainText(/massimo quattro/);
  expect(await page.locator(".relay-row").count()).toBeGreaterThan(4);
});

test("a local ws:// relay needs confirmation, must be loopback and is never saved with the public list", async ({ page }) => {
  await richClient(page, { port: "", clock: false });
  await goTo(page, "relays");
  const start = await page.locator(".relay-row").count();

  await add(page, "ws://192.168.1.50:7777", { confirm: true });
  await expect(page.locator("#toast")).toContainText(/questo computer/);
  await add(page, "ws://relay.example.org", { confirm: true });
  await expect(page.locator("#toast")).toContainText(/questo computer/);
  await add(page, "ws://localhost:7777"); // no confirmation ticked
  await expect(page.locator("#toast")).toContainText(/Conferma/);
  expect(await page.evaluate(() => localStorage.getItem("outkast-local-relays"))).toBeNull();
  await expect(page.locator(".relay-row")).toHaveCount(start);

  await add(page, "ws://localhost:7777", { confirm: true });
  await expect(page.locator(".relay-row")).toHaveCount(start + 1);
  await expect(page.locator(".relay-tag")).toContainText(/Locale/);
  const stored = await page.evaluate(() => ({
    local: JSON.parse(localStorage.getItem("outkast-local-relays")),
    lists: Object.keys(localStorage).filter((k) => k.startsWith("outkast-relays")).map((k) => localStorage.getItem(k)),
  }));
  expect(stored.local).toEqual(["ws://localhost:7777"]);
  for (const list of stored.lists) expect(list).not.toContain("ws://");

  // It survives a reload (own allow-list) and can be removed again.
  await page.reload();
  await expect(page.locator(".relay-tag")).toContainText(/Locale/);
  await page.locator(".relay-row", { has: page.locator(".relay-tag") }).getByRole("button").click();
  await expect(page.locator(".relay-tag")).toHaveCount(0);
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem("outkast-local-relays")))).toEqual([]);
});

test("a ws:// address planted in local storage by something else is ignored", async ({ page }) => {
  await richClient(page, { port: "", clock: false, login: false });
  const sockets = [];
  page.on("websocket", (ws) => sockets.push(ws.url()));
  await page.evaluate(() => {
    localStorage.setItem("outkast-relays", JSON.stringify(["ws://192.168.1.50:7777", "ws://169.254.169.254", "wss://relay.example.org"]));
    localStorage.setItem("outkast-local-relays", JSON.stringify(["ws://192.168.1.50:7777", "ws://10.0.0.1"]));
  });
  await page.reload();
  await goTo(page, "relays");
  await expect(page.locator(".relay-url")).toHaveText(["wss://relay.example.org"]);
  expect(await page.locator(".relay-tag").count()).toBe(0);
});
