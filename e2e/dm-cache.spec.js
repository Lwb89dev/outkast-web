import { test, expect } from "@playwright/test";
import { richClient } from "./visual/rich-client.js";
import { finalizeEvent } from "nostr-tools";
import { FIXED_NOW } from "./visual/rich-client.js";

test.use({ viewport: { width: 1440, height: 900 } });

test("coming back to the messages keeps the same conversations, avatars, open chat and draft, and decrypts nothing again", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.evaluate(() => {
    window.__decrypts = 0;
    const original = window.__visualNip44;
    window.__visualNip44 = (...args) => { window.__decrypts++; return original(...args); };
  });
  const messages = page.locator('.sidebar .nav[data-view="messages"]'), home = page.locator('.sidebar .nav[data-view="global"]');
  await messages.click();
  const rows = page.locator(".conversation");
  await expect.poll(() => rows.count(), { timeout: 10000 }).toBeGreaterThanOrEqual(2);
  await rows.first().click();
  await expect(page.locator("#messages-list .chat-message").first()).toBeVisible();
  await page.locator("#chat-text").fill("bozza da non perdere");
  await expect.poll(() => page.evaluate(() => window.__decrypts)).toBeGreaterThan(0);
  const decrypted = await page.evaluate(() => window.__decrypts);
  await page.evaluate(() => {
    window.__kept = {
      row: document.querySelector(".conversation"),
      avatar: document.querySelector(".conversation img"),
      message: document.querySelector("#messages-list .chat-message"),
      app: document.querySelector("#messages-app"),
    };
  });

  for (let visit = 0; visit < 2; visit++) {
    await home.click();
    await expect(page.locator("#messages-app")).toHaveCount(0);
    await messages.click();
    await expect(rows.first()).toBeVisible();
    const same = await page.evaluate(() => ({
      app: document.querySelector("#messages-app") === window.__kept.app,
      row: document.querySelector(".conversation") === window.__kept.row,
      avatar: document.querySelector(".conversation img") === window.__kept.avatar,
      message: document.querySelector("#messages-list .chat-message") === window.__kept.message,
      pane: document.querySelector("#messages-app").dataset.pane,
      draft: document.querySelector("#chat-text").value,
      loaded: document.querySelector(".conversation img")?.dataset.loaded,
    }));
    expect(same).toEqual({ app: true, row: true, avatar: true, message: true, pane: "conversation", draft: "bozza da non perdere", loaded: "true" });
  }
  expect(await page.evaluate(() => window.__decrypts)).toBe(decrypted);
});

test("DMs use the inbox relay even when it is absent from the feed selection", async ({ page }) => {
  await richClient(page, { port: "", extra: (f) => [finalizeEvent({
    kind: 10050, created_at: FIXED_NOW / 1000 - 10,
    tags: [["relay", "wss://inbox.example"]], content: "",
  }, f.keys.nadia)] });
  await page.locator('.sidebar .nav[data-view="messages"]').click();
  await expect.poll(() => page.locator(".conversation").count()).toBeGreaterThanOrEqual(2);
  const inboxRequests = await page.evaluate(() => window.__visualRequests.filter((r) => r.type === "REQ" && r.filters.some((f) => f.kinds?.includes(1059))));
  expect(inboxRequests.length).toBeGreaterThan(0);
  expect(inboxRequests.every((r) => new URL(r.url).hostname === "inbox.example")).toBe(true);
});

test("the reconnect control recovers failed decryptions on an active inbox", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.evaluate(() => {
    const decrypt = window.__visualNip44;
    window.__rejectDecrypt = true;
    window.__visualNip44 = (...args) => {
      if (window.__rejectDecrypt) return Promise.reject(new Error("Permission denied"));
      return decrypt(...args);
    };
  });
  await page.locator('.sidebar .nav[data-view="messages"]').click();
  await expect(page.locator("#messages-errors")).toContainText("decifrare");
  await page.evaluate(() => window.__rejectDecrypt = false);
  await page.locator(".chat-tools summary").click();
  await page.locator("#inbox-retry").click();
  await expect.poll(() => page.locator(".conversation").count()).toBeGreaterThanOrEqual(2);
  await expect(page.locator("#messages-errors")).toBeEmpty();
});
