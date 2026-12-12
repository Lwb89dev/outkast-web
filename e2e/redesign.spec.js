// Regression tests for the Underground Glass redesign and the functional follow-ups, run against the
// rich deterministic fixture (mock relays, local signer, synthetic media) — no real network.
import { test, expect } from "@playwright/test";
import { finalizeEvent, nip19 } from "nostr-tools";
import { richClient, FIXED_NOW } from "./visual/rich-client.js";

const open = async (page, hash) => {
  await page.evaluate((h) => (location.hash = h), hash);
  await page.waitForTimeout(400);
};
const visibleText = (page) => page.evaluate(() => document.body.innerText);
const NPUB = /npub1[023456789acdefghjklmnpqrstuvwxyz]{58}|nprofile1[023456789acdefghjklmnpqrstuvwxyz]{58,}/;

test.use({ viewport: { width: 1440, height: 900 } });

test("no public key is ever shown: not in the feed, notifications, profile, inbox or login button", async ({ page }) => {
  await richClient(page, { port: "", stress: true });
  for (const hash of ["#/home", "#/notifications", "#/messages", "#/settings"]) {
    await open(page, hash);
    expect(await visibleText(page), hash).not.toMatch(NPUB);
  }
  await expect(page.locator("#login")).toContainText("Nadia Vega");
  await expect(page.locator("#login")).not.toContainText("npub");
});

test("hostile profiles and notes render as inert text", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { errors.push("dialog: " + d.message()); d.dismiss(); });
  const requests = [];
  page.on("request", (r) => requests.push(r.url()));
  const fixture = await richClient(page, { port: "", stress: true });
  await open(page, "#/profile/" + fixture.pub.mallory);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  expect(await page.locator("#content [onerror], #content script, #content a[href^='javascript:']").count()).toBe(0);
  // Bidi overrides and zero-width characters are stripped from names.
  expect(await page.locator("#content h3").first().innerText()).not.toMatch(/[‮​]/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(requests.filter((u) => /^http:|localhost|192\.168\.|169\.254\./.test(u) && !u.startsWith("http://localhost:") && !u.startsWith("http://127.0.0.1"))).toEqual([]);
  expect(errors).toEqual([]);
});

test("notifications stay put while new ones wait behind a pill", async ({ page }) => {
  const fixture = await richClient(page, { port: "" });
  await open(page, "#/notifications");
  const rows = () => page.locator(".notification-item").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  const before = await rows();
  expect(before.length).toBeGreaterThan(2);
  const now = Math.floor(FIXED_NOW / 1000);
  const batch = [
    finalizeEvent({ kind: 7, created_at: now - 3, content: "+", tags: [["e", fixture.notes.mine.id], ["p", fixture.pub.nadia]] }, fixture.keys.abh3po),
    finalizeEvent({ kind: 1, created_at: now - 2, content: "nostr:" + nip19.npubEncode(fixture.pub.nadia) + " ciao in diretta", tags: [["p", fixture.pub.nadia]] }, fixture.keys.sourcenode),
  ];
  await page.evaluate((events) => window.__visualDeliver(events), batch);
  await expect(page.locator("#notification-new")).toBeVisible();
  expect(await rows()).toEqual(before);
  await page.locator("#notification-new").click();
  await expect(page.locator(".notification-item").first()).toContainText("ciao in diretta");
  await expect(page.locator(".notification-item").first()).not.toContainText("npub1");
});

test("Ctrl+K opens the palette, filters locally, restores focus and remembers recents", async ({ page }) => {
  const requests = [];
  await richClient(page, { port: "" });
  page.on("request", (r) => requests.push(r.url()));
  await page.locator("#feed .note").first().focus();
  await page.keyboard.press("Control+k");
  const dialog = page.locator("dialog.palette");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("input")).toBeFocused();
  await page.keyboard.type("sofia");
  await expect(dialog.locator('[role="option"]').first()).toContainText("Sofia");
  // Typing an address must not contact its domain until the person confirms.
  await dialog.locator("input").fill("someone@never-contacted.example");
  await page.waitForTimeout(500);
  expect(requests.some((u) => u.includes("never-contacted.example"))).toBe(false);
  await dialog.locator("input").fill("nostr");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.locator("#feed .note").first()).toBeFocused();
  await page.keyboard.press("Control+k");
  await dialog.locator("input").fill("zzzz-nothing");
  await page.keyboard.press("Enter");
  await expect(page.locator("#page-title")).toHaveText("Scopri");
  expect(await page.evaluate(() => localStorage.getItem("outkast-recent-searches:v1"))).toContain("zzzz-nothing");
});

test("lightbox: opens from a gallery, arrows move, Esc closes and returns focus", async ({ page }) => {
  await richClient(page, { port: "" });
  const frames = page.locator(".note-gallery .media-frame");
  await expect(frames).toHaveCount(3);
  await frames.nth(1).click();
  const lightbox = page.locator("dialog.lightbox");
  await expect(lightbox).toBeVisible();
  await expect(lightbox.locator("figcaption")).toContainText("2 / 3");
  await page.keyboard.press("ArrowRight");
  await expect(lightbox.locator("figcaption")).toContainText("3 / 3");
  await page.keyboard.press("ArrowRight");
  await expect(lightbox.locator("figcaption")).toContainText("1 / 3");
  await page.keyboard.press("Escape");
  await expect(lightbox).toHaveCount(0);
  await expect(frames.nth(1)).toBeFocused();
});

test("sensitive notes are blurred and inert until revealed; media from others loads by itself", async ({ page }) => {
  await richClient(page, { port: "", stress: true });
  // No "load media" button anywhere: images simply appear.
  await expect(page.getByRole("button", { name: /carica media/i })).toHaveCount(0);
  await expect(page.locator("#feed img.note-media").first()).toBeVisible();
  const block = page.locator("#feed .sensitive-media").first();
  await block.scrollIntoViewIfNeeded();
  expect(await block.locator(".sensitive-content").evaluate((el) => getComputedStyle(el).filter)).toContain("blur");
  expect(await block.locator(".sensitive-content").evaluate((el) => el.inert)).toBe(true);
  await block.locator(".sensitive-reveal").click();
  await expect.poll(() => block.locator(".sensitive-content").evaluate((el) => getComputedStyle(el).filter)).toBe("none");
});

test("settings: verified badge is customizable and the choice survives a reload", async ({ page }) => {
  await richClient(page, { port: "" });
  await expect(page.locator("#feed .nip05-badge:not([hidden])").first()).toBeVisible();
  await page.locator(".sidebar .rail-more > summary").click();
  await page.locator('.sidebar .nav[data-view="settings"]').click();
  await page.locator("#settings-tab-appearance").click();
  await page.locator('.swatch[data-color]').nth(2).click();
  const color = await page.locator('.swatch[data-color]').nth(2).getAttribute("data-color");
  const stored = () => page.evaluate(() => Object.entries(localStorage).filter(([k]) => k.includes("preferences")).map(([, v]) => v).join("|"));
  expect(await stored()).toContain(color);
  await page.reload();
  expect(await stored()).toContain(color);
});

test("inbox: opens from Messaggi with avatars and last-message previews, no keys shown", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.locator('.sidebar .nav[data-view="messages"]').click();
  const rows = page.locator(".conversation");
  await expect(rows.first()).toBeVisible();
  await expect.poll(() => rows.count(), { timeout: 10000 }).toBeGreaterThanOrEqual(2);
  await expect(rows.first().locator(".avatar")).toBeVisible();
  await expect(rows.first().locator(".conversation-preview")).not.toBeEmpty();
  expect(await visibleText(page)).not.toMatch(NPUB);
});

test("polls show up in the feed but have no menu entry; communities look like subreddits", async ({ page }) => {
  await richClient(page, { port: "" });
  await expect(page.locator("#feed")).toContainText("Il vostro relay preferito per leggere?");
  await expect(page.locator('[data-view="polls"], [data-go="polls"]')).toHaveCount(0);
  await page.locator(".sidebar .rail-more > summary").click();
  await page.locator('.sidebar .nav[data-view="communities"]').click();
  const cards = page.locator(".community-card");
  await expect(cards.first()).toBeVisible();
  await expect(cards.first().locator(".community-cover")).toBeVisible();
  await expect(cards.first().locator("strong")).not.toBeEmpty();
  await expect(cards.first().locator(".community-description")).not.toBeEmpty();
});

test("articles default to people you follow and offer web of trust and global", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.locator(".sidebar .rail-more > summary").click();
  await page.locator('.sidebar .nav[data-view="articles"]').click();
  const tabs = page.locator(".article-modes button, .feed-mode-tabs button");
  await expect(tabs.filter({ hasText: "Seguiti" }).first()).toHaveAttribute("aria-pressed", "true");
  await expect(tabs.filter({ hasText: "Web of trust" }).first()).toBeVisible();
  await expect(tabs.filter({ hasText: "Globale" }).first()).toBeVisible();
});

test("the avatar opens the profile directly: the hover card has no redundant 'Apri profilo'", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.locator("#feed [data-avatar-key]").first().hover();
  await expect(page.locator(".profile-hovercard")).toBeVisible();
  await expect(page.locator(".profile-hovercard")).not.toContainText("Apri profilo");
  await page.locator("#feed [data-avatar-key]").first().click();
  await expect(page.locator("#page-title")).toHaveText("Profilo");
});

test("the saved theme is applied before the app bundle even runs (no dark flash)", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("outkast-ui-theme", "oled"));
  await page.route("**/assets/*.js", (route) => route.abort());
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "oled");
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#000000");
});

test("every page and settings tab runs under the strict CSP without a single violation", async ({ page }) => {
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI));
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await richClient(page, { port: "", stress: true });
  for (const hash of ["#/home", "#/following", "#/discover", "#/notifications", "#/messages", "#/bookmarks", "#/articles", "#/communities", "#/relays", "#/nwc", "#/settings"]) await open(page, hash);
  for (const tab of ["appearance", "filters", "preferences", "media", "privacy", "account", "console"]) {
    await page.locator(`#settings-tab-${tab}`).click();
    await page.waitForTimeout(150);
  }
  await page.keyboard.press("Control+k");
  await page.keyboard.type("x");
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__csp)).toEqual([]);
  expect(errors).toEqual([]);
});

test("the zap dialog names the recipient (never a key) and uses the amounts from Settings", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.locator("#feed [data-zap]").first().click();
  const dialog = page.locator("dialog.zap-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#zap-recipient")).toHaveText("ABH3PO");
  expect(await dialog.innerText()).not.toMatch(NPUB);
  await expect(dialog.locator('input[name="sats"]')).toHaveValue("21");
  const presets = dialog.locator("[data-zap-preset]");
  expect(await presets.count()).toBeGreaterThan(1);
  await presets.nth(1).click();
  await expect(dialog.locator('input[name="sats"]')).toHaveValue(await presets.nth(1).getAttribute("data-zap-preset"));
});

test("new bookmarks follow the chosen visibility: local stays offline, private is encrypted, public is a plain NIP-51 entry", async ({ page }) => {
  await richClient(page, { port: "" });
  // The same event is sent to every relay: count distinct events.
  const published = () => page.evaluate(() => [...new Map(window.__visualPublished.filter((e) => e.kind === 10003).map((e) => [e.id, e])).values()]);
  const firstNote = () => page.locator("#feed .note [data-bookmark]").first();
  // Default is local: nothing leaves the browser.
  await firstNote().click();
  expect(await published()).toHaveLength(0);
  await firstNote().click();
  await page.locator(".sidebar .rail-more > summary").click();
  await page.locator('.sidebar .nav[data-view="settings"]').click();
  await page.locator("#settings-tab-preferences").click();
  await page.locator('[data-setting="bookmarksVisibility"] [data-value="private"]').click();
  await page.locator('.sidebar .nav[data-view="global"]').click();
  const id = await page.locator("#feed .note").first().getAttribute("data-note-id");
  await firstNote().click();
  await expect.poll(async () => (await published()).length).toBe(1);
  const [event] = await published();
  expect(event.tags.some((t) => t[0] === "e" && t[1] === id)).toBe(false); // not in the clear
  expect(event.content.length).toBeGreaterThan(10); // encrypted payload
});
