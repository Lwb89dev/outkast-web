import { test, expect } from "@playwright/test";
import { finalizeEvent, nip59 } from "nostr-tools";
import { richClient, FIXED_NOW, mediaFor } from "./visual/rich-client.js";

const now = Math.floor(FIXED_NOW / 1000);
const hash = "ab".repeat(32);
const blossom = "https://blossom.example/" + hash;
test.use({ viewport: { width: 1440, height: 900 } });

test("mark all DMs clears inbox, requests and badge; the next arrival stays unread", async ({ page }) => {
  const f = await richClient(page, { port: "" });
  await page.evaluate(() => location.hash = "#/messages");
  const mark = page.locator("#inbox-read-all");
  await expect(mark).toBeEnabled();
  await expect.poll(() => page.locator(".conversation-meta b").count()).toBeGreaterThan(0);
  await mark.click();
  await expect(page.locator("#messages-badge")).toHaveText("");
  await expect(page.locator(".conversation-meta b")).toHaveCount(0);
  await expect(mark).toBeDisabled();
  await page.locator('[data-chat-tab="requests"]').click();
  await expect(page.locator(".conversation-meta b")).toHaveCount(0);
  const rumor = nip59.createRumor({ kind: 14, created_at: now, tags: [["p", f.pub.nadia]], content: "Nuovo messaggio" }, f.keys.ottavia);
  const realNow = Date.now;
  let wrap;
  try {
    Date.now = () => FIXED_NOW;
    wrap = nip59.createWrap(nip59.createSeal(rumor, f.keys.ottavia, f.pub.nadia), f.pub.nadia);
  } finally { Date.now = realNow; }
  await page.evaluate((event) => window.__visualDeliver([event]), wrap);
  await expect(page.locator("#messages-badge")).toHaveText("1");
  await expect(mark).toBeEnabled();
  await mark.click();
  await expect(page.locator("#messages-badge")).toHaveText("");
});

test("notification Blossom images render and open the lightbox without opening the post", async ({ page }) => {
  await richClient(page, { port: "", extra: (f) => [
    finalizeEvent({ kind: 1, created_at: now - 1, content: "Guarda " + blossom,
      tags: [["p", f.pub.nadia], ["imeta", "url " + blossom, "m image/png", "dim 960x540"]] }, f.keys.marco),
  ], routes: async (route, url) => {
    if (url.hostname !== "blossom.example") return false;
    await route.fulfill({ contentType: "image/png", body: mediaFor("wide.png") }); return true;
  } });
  await page.evaluate(() => location.hash = "#/notifications");
  const image = page.locator('.notification-preview img.note-media').first();
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute("src", blossom);
  await expect.poll(() => image.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  await image.click();
  await expect(page.locator("dialog.lightbox")).toBeVisible();
  await expect(page).toHaveURL(/#\/notifications$/);
});

test("reactions quote their target images and notification media obeys Privacy", async ({ page }) => {
  await richClient(page, { port: "", extra: (f) => {
    const mine = finalizeEvent({ kind: 1, created_at: now - 2, content: blossom + ".png", tags: [] }, f.keys.nadia);
    return [mine, finalizeEvent({ kind: 7, created_at: now - 1, content: "+", tags: [["e", mine.id], ["p", f.pub.nadia]] }, f.keys.marco)];
  }, routes: async (route, url) => {
    if (url.hostname !== "blossom.example") return false;
    await route.fulfill({ contentType: "image/png", body: mediaFor("wide.png") }); return true;
  } });
  await page.evaluate(() => location.hash = "#/notifications");
  await expect(page.locator(".notification-quoted img.note-media").first()).toBeVisible();
  await page.evaluate(() => { localStorage.setItem("outkast-privacy:media", "false"); location.hash = "#/home"; });
  await page.evaluate(() => location.hash = "#/notifications");
  await expect(page.locator(".notification-list img.note-media")).toHaveCount(0);
  await expect(page.locator(`.notification-quoted a[href="${blossom}.png"]`)).toBeVisible();
});

test("pixel themes apply from Settings, survive reload and keep the quick toggle in the pixel family", async ({ page }) => {
  await richClient(page, { port: "" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.evaluate(() => location.hash = "#/settings");
  await page.locator("#settings-tab-appearance").click();
  for (const theme of ["pixel-light", "pixel-dark"]) {
    await page.locator(`[data-appearance="theme"] [data-value="${theme}"]`).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    expect(await page.locator("body").evaluate((el) => getComputedStyle(el).fontFamily)).toContain("Courier New");
    expect(await page.locator(".choice-row button").first().evaluate((el) => getComputedStyle(el).borderRadius)).toBe("0px");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await page.locator("#settings-tab-appearance").click();
    await expect(page.locator(`[data-appearance="theme"] [data-value="${theme}"]`)).toHaveAttribute("aria-checked", "true");
    await page.screenshot({ path: `artifacts/${theme}-settings.png`, fullPage: true });
  }
  await page.locator(".sidebar .theme-toggle").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "pixel-light");
  await expect(page.locator('[data-appearance="theme"] [data-value="pixel-light"]')).toHaveAttribute("aria-checked", "true");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "artifacts/pixel-light-mobile.png", fullPage: true });
});

for (const theme of ["pixel-light", "pixel-dark"]) test(`${theme} is applied before the app loads`, async ({ page }) => {
  await page.addInitScript((theme) => localStorage.setItem("outkast-ui-theme", theme), theme);
  await page.route("**/assets/*.js", (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", theme === "pixel-light" ? "#F4F0D8" : "#111827");
});

test("profile count uses COUNT and its persisted cache; follower lists are requested only when opened", async ({ page }) => {
  const f = await richClient(page, { port: "" });
  await page.evaluate(() => window.__visualRequests = []);
  await page.evaluate((key) => location.hash = "#/profile/" + key, f.pub.marco);
  await expect(page.locator("#follower-count")).toHaveText("1");
  const requests = () => page.evaluate((key) => window.__visualRequests.filter((r) => r.filters.some((f) => f.kinds?.includes(3) && f["#p"]?.includes(key))), f.pub.marco);
  expect((await requests()).some((r) => r.type === "COUNT")).toBe(true);
  expect((await requests()).some((r) => r.type === "REQ")).toBe(false);
  await page.reload();
  await expect(page.locator("#follower-count")).toHaveText("1");
  expect(await requests()).toEqual([]);
  await page.locator("#profile-followers").click();
  await expect.poll(async () => (await requests()).some((r) => r.type === "REQ")).toBe(true);
});

test("an unsupported COUNT falls back to verified, deduplicated lists and persists a partial count", async ({ page }) => {
  const f = await richClient(page, { port: "", extra: (f) =>
    ["contra", "sofia", "sourcenode", "giulia", "ottavia"].map((name) => finalizeEvent({
      kind: 3, created_at: FIXED_NOW / 1000 - 10, tags: [["p", f.pub.marco]], content: "",
    }, f.keys[name])),
  });
  await page.evaluate((key) => {
    const original = WebSocket.prototype.send;
    WebSocket.prototype.send = function (raw) {
      const [type, id, filter] = JSON.parse(raw);
      if (type === "COUNT" && filter["#p"]?.includes(key)) {
        const count = new URL(this.url).hostname === "relay.damus.io" ? 1 : null;
        queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(["COUNT", id, { count }]) }));
        return;
      }
      return original.call(this, raw);
    };
    window.__visualRequests = [];
    location.hash = "#/profile/" + key;
  }, f.pub.marco);
  await expect(page.locator("#follower-count")).toHaveText("6+");
  expect(await page.evaluate((key) => window.__visualRequests.some((r) => r.type === "REQ" && r.filters.some((f) => f.kinds?.includes(3) && f["#p"]?.includes(key))), f.pub.marco)).toBe(true);
  await page.reload();
  await expect(page.locator("#follower-count")).toHaveText("6+");
});

test("the public index requires opt-in, persists the choice and stops using indexed figures when disabled", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/profile-counts?pubkey=*", async (route) => {
    requests++;
    expect(route.request().headers().cookie).toBeUndefined();
    await route.fulfill({ contentType: "application/json", body: '{"followers":1726}' });
  });
  const f = await richClient(page, { port: "" });
  await page.evaluate((key) => location.hash = "#/profile/" + key, f.pub.marco);
  await expect(page.locator("#follower-count")).toHaveText(/^\d+\+?$/);
  expect(requests).toBe(0);
  await page.evaluate(() => location.hash = "#/settings");
  await page.locator("#settings-tab-privacy").click();
  const toggle = page.locator("#pref-followerIndex");
  await expect(toggle).not.toBeChecked();
  await expect(toggle.locator("..")).toContainText("IP del server OUTKAST");
  await toggle.check();
  await page.evaluate((key) => { window.__visualRequests = []; location.hash = "#/profile/" + key; }, f.pub.marco);
  await expect(page.locator("#follower-count")).toHaveText("1726");
  await expect(page.locator("#follower-count")).toHaveAttribute("title", "Indice pubblico di Nostrich");
  expect(requests).toBe(1);
  expect(await page.evaluate((key) => window.__visualRequests.some((r) => r.type === "COUNT" && r.filters.some((f) => f["#p"]?.includes(key))), f.pub.marco)).toBe(false);
  await page.reload();
  await expect(page.locator("#follower-count")).toHaveText("1726");
  expect(requests).toBe(1);
  await page.evaluate(() => location.hash = "#/settings");
  await page.locator("#settings-tab-privacy").click();
  await page.locator("#pref-followerIndex").uncheck();
  await page.evaluate((key) => location.hash = "#/profile/" + key, f.pub.marco);
  await expect(page.locator("#follower-count")).toHaveText(/^\d+\+?$/);
  await expect(page.locator("#follower-count")).toHaveAttribute("title", "Conteggio dai relay selezionati");
  await page.reload();
  await expect(page.locator("#follower-count")).toHaveText(/^\d+\+?$/);
  await expect(page.locator("#follower-count")).toHaveAttribute("title", "Conteggio dai relay selezionati");
  expect(requests).toBe(1);
});

test("an unavailable index leaves profiles, relay counts and navigation functional", async ({ page }) => {
  await page.route("**/api/profile-counts?pubkey=*", (route) => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  const f = await richClient(page, { port: "" });
  await page.evaluate(() => location.hash = "#/settings");
  await page.locator("#settings-tab-privacy").click();
  await page.locator("#pref-followerIndex").check();
  await page.evaluate((key) => location.hash = "#/profile/" + key, f.pub.marco);
  await expect(page.locator("#follower-count")).toHaveText(/^\d+\+?$/);
  await expect(page.locator("#follower-count")).toHaveAttribute("title", "Conteggio dai relay selezionati");
  await page.evaluate(() => location.hash = "#/home");
  await expect(page.locator("#feed .note").first()).toBeVisible();
});
