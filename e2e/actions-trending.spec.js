import { test, expect } from "@playwright/test";
import { finalizeEvent, nip59 } from "nostr-tools";
import { richClient, FIXED_NOW } from "./visual/rich-client.js";

const now = Math.floor(FIXED_NOW / 1000);
test.use({ viewport: { width: 1440, height: 900 } });
const published = (page) => page.evaluate(() => [...new Map(window.__visualPublished.map((e) => [e.id, e])).values()]);

test("one heart opens on hover without taking focus or sending a reaction; choosing one publishes once", async ({ page }) => {
  await richClient(page, { port: "" });
  const note = page.locator("#feed .note").first();
  await expect(note.locator("[data-react]")).toHaveCount(1);
  await expect(note.locator(".act-react, .menu-react")).toHaveCount(0);
  await expect(note.locator(".note-actions > button").last()).toHaveAttribute("data-share");
  await page.locator("#note").focus();
  await note.locator("[data-react]").hover();
  await expect(page.locator(".reaction-picker")).toBeVisible();
  await expect(page.locator("#note")).toBeFocused();
  expect((await published(page)).filter((e) => e.kind === 7)).toHaveLength(0);
  await page.locator('[data-react-unicode="🔥"]').click();
  await expect.poll(async () => (await published(page)).filter((e) => e.kind === 7).length).toBe(1);
  await expect(note.locator("[data-react]")).toHaveAttribute("aria-pressed", "true");
  await note.locator("[data-react]").click();
  await page.locator('[data-react-unicode="🔥"]').click();
  await expect(note.locator("[data-react]")).toHaveAttribute("aria-pressed", "false");
});

test("repost opens a repost/quote menu without publishing; choosing Repost toggles and Escape restores focus", async ({ page }) => {
  await richClient(page, { port: "" });
  const note = page.locator("#feed .note").first();
  const repost = note.locator("[data-repost]");
  await repost.click();
  await expect(repost).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator('.repost-menu [role="menuitem"]')).toHaveCount(2);
  await expect(page.locator("[data-repost-confirm]")).toHaveText("Ripubblica");
  await expect(page.locator("[data-repost-quote]")).toHaveText("Cita nota");
  expect((await published(page)).filter((e) => e.kind === 6)).toHaveLength(0);
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("[data-repost-quote]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".repost-menu")).toHaveCount(0);
  await expect(repost).toHaveAttribute("aria-expanded", "false");
  await expect(repost).toBeFocused();
  await repost.click();
  await page.locator("[data-repost-confirm]").click();
  await expect(page.locator(".repost-menu")).toHaveCount(0);
  await expect.poll(async () => (await published(page)).filter((e) => e.kind === 6).length).toBe(1);
  await expect(repost).toHaveAttribute("aria-pressed", "true");
  await repost.click();
  await expect(page.locator("[data-repost-confirm]")).toHaveText("Annulla repost");
  await expect(page.locator("[data-repost-undo]")).toHaveCount(1);
  await page.locator("[data-repost-confirm]").click();
  await expect.poll(async () => (await published(page)).filter((e) => e.kind === 5).length).toBe(1);
  await expect(repost).toHaveAttribute("aria-pressed", "false");
});

test("quoting opens a modal preview without placing a raw reference in the page composer", async ({ page }) => {
  await richClient(page, { port: "" });
  const note = page.locator("#feed .note").first();
  await note.locator("[data-repost]").click();
  await page.locator("[data-repost-quote]").click();
  await expect(page.locator(".repost-menu")).toHaveCount(0);
  const dialog = page.locator(".quote-dialog[open]");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".quote-card")).toContainText("Has anyone done a marketplace");
  await expect(dialog.locator("#quote-note")).toHaveValue("");
  await expect(dialog.locator("#quote-note")).toBeFocused();
  await expect(page.locator("#note")).toHaveValue("");
  await expect(dialog).not.toContainText("nostr:nevent");
  expect(await published(page)).toHaveLength(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(note.locator("[data-repost]")).toBeFocused();
  await page.setViewportSize({ width: 320, height: 740 });
  await note.locator("[data-repost]").click();
  const box = await page.locator(".repost-menu").boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("share copies an absolute note link; Escape dismisses the menu and restores focus", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await richClient(page, { port: "", login: false });
  const note = page.locator("#feed .note").first(), id = await note.getAttribute("data-note-id");
  const share = note.locator("[data-share]");
  await share.click();
  await expect(page.locator('.share-menu [role="menuitem"]')).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.locator(".share-menu")).toHaveCount(0);
  await expect(share).toBeFocused();
  await share.click();
  await page.locator("[data-copy-link]").click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(new URL(`/#/thread/${id}`, page.url()).href);
  expect(await published(page)).toHaveLength(0);
});

test("forwarding waits for Send, sends an encrypted note reference and opens it in the chosen chat", async ({ page }) => {
  const f = await richClient(page, { port: "", extra: (f) => [
    finalizeEvent({ kind: 10050, created_at: now, content: "", tags: [["relay", "wss://relay.damus.io"]] }, f.keys.marco),
  ] });
  const note = page.locator("#feed .note").first(), id = await note.getAttribute("data-note-id");
  await note.locator("[data-share]").click();
  await page.locator("[data-forward]").click();
  const dialog = page.locator("dialog.share-dialog");
  await expect(dialog).toBeVisible();
  await dialog.locator(`[data-share-person="${f.pub.marco}"]`).click();
  expect((await published(page)).filter((e) => e.kind === 1059)).toHaveLength(0);
  await dialog.getByRole("button", { name: "Inoltra", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/#\/messages$/);
  const wraps = (await published(page)).filter((e) => e.kind === 1059);
  const receiver = wraps.find((e) => e.tags.some((t) => t[0] === "p" && t[1] === f.pub.marco));
  const rumor = nip59.unwrapEvent(receiver, f.keys.marco);
  expect(rumor.content).toMatch(/^nostr:nevent1/);
  await expect(page.locator(`#messages-list a[href="#/thread/${id}"]`)).toBeVisible();
  await page.locator(`#messages-list a[href="#/thread/${id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`#/thread/${id}$`));
});

test("cancel forwarding does not send anything; share remains usable on a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await richClient(page, { port: "" });
  const note = page.locator("#feed .note").first();
  await expect(note.locator("[data-react]")).toBeVisible();
  await note.locator("[data-share]").click();
  const menu = page.locator(".share-menu");
  const box = await menu.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(320);
  await page.locator("[data-forward]").click();
  await page.locator("[data-share-cancel]").click();
  expect((await published(page)).filter((e) => e.kind === 1059)).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("trending ranks distinct people, shows one note per author and remembers 1/4/24h windows", async ({ page }) => {
  const f = await richClient(page, { port: "", extra: (f) => {
    const strong = finalizeEvent({ kind: 1, created_at: now - 7200, tags: [], content: "Una nota molto discussa" }, f.keys.sofia);
    const another = finalizeEvent({ kind: 1, created_at: now - 7000, tags: [], content: "Seconda nota dello stesso autore" }, f.keys.sofia);
    return [strong, another,
      ...[f.keys.contra, f.keys.marco, f.keys.giulia, f.keys.abh3po, f.keys.ottavia, f.keys.pixelmonk].map((key) => finalizeEvent({ kind: 1, created_at: now - 60, tags: [["q", strong.id]], content: "La consiglio" }, key)),
      finalizeEvent({ kind: 7, created_at: now - 60, tags: [["e", another.id]], content: "+" }, f.keys.marco),
    ];
  } });
  await page.locator('[data-feed-mode="trending"]').click();
  await expect(page.locator("[data-trending-hours]")).toHaveText(["1 h", "4 h", "24 h"]);
  await expect(page.locator("#feed .note").first()).toContainText("Una nota molto discussa");
  const authors = await page.locator("#feed .note .note-who [data-profile]").evaluateAll((buttons) => buttons.map((b) => b.dataset.profile));
  expect(new Set(authors).size).toBe(authors.length);
  await page.locator('[data-trending-hours="1"]').click();
  await expect(page.locator("#feed")).not.toContainText("Una nota molto discussa");
  await page.reload();
  await expect(page.locator('[data-trending-hours="1"]')).toHaveAttribute("aria-pressed", "true");
});
