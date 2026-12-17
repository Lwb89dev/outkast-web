import { test, expect } from "@playwright/test";
import { richClient } from "./visual/rich-client.js";
import { OUTKAST_EMOJI } from "../src/ui/outkast-emoji.js";

const published = (page) => page.evaluate(() => [...new Map(window.__visualPublished.map((e) => [e.id, e])).values()]);
test.use({ viewport: { width: 1440, height: 900 } });

test("the composer searches the complete Unicode catalog and filters skin tones", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.locator("#note").focus();
  await page.locator('[data-tool="emoji"]').click();
  const browser = page.locator("#composer-popover");
  await expect(browser.locator(".emoji-result-count")).toContainText("3963");
  expect(await browser.locator("[data-emoji]").count()).toBeLessThanOrEqual(96);
  await browser.locator(".emoji-search").fill("phoenix");
  await expect(browser.locator('[data-emoji="🐦‍🔥"]')).toBeVisible();
  await browser.locator('[data-emoji="🐦‍🔥"]').click();
  await expect(page.locator("#note")).toHaveValue("🐦‍🔥");
  await browser.locator(".emoji-search").fill("thumbs up");
  await browser.locator(".emoji-tone").selectOption("3");
  await expect(browser.locator("[data-emoji]")).toHaveCount(1);
  await expect(browser.locator('[data-emoji="👍🏽"]')).toBeVisible();
});

test("OUTKAST faces render locally and publish NIP-30 reaction tags without publishing a pack automatically", async ({ page }) => {
  await richClient(page, { port: "" });
  const note = page.locator("#feed .note").first();
  await note.locator("[data-react]").hover();
  await page.locator("[data-react-expand]").click();
  const picker = page.locator(".reaction-picker");
  await picker.locator('[data-emoji-kind="outkast"]').click();
  await expect(picker.locator(".outkast-grid button")).toHaveCount(36);
  const image = picker.locator(".outkast-grid img").first();
  await expect.poll(() => image.evaluate((img) => img.complete && img.naturalWidth === 256)).toBe(true);
  expect((await published(page)).filter((e) => [10030, 30030].includes(e.kind))).toHaveLength(0);
  const emoji = OUTKAST_EMOJI[0];
  await picker.locator(`[data-outkast-emoji="${emoji.shortcode}"]`).click();
  await expect.poll(async () => (await published(page)).filter((e) => e.kind === 7).length).toBe(1);
  const reaction = (await published(page)).find((e) => e.kind === 7);
  expect(reaction.content).toBe(`:${emoji.shortcode}:`);
  expect(reaction.tags).toContainEqual(["emoji", emoji.shortcode, emoji.url]);
});

test("reopening the composer emoji menu and the reaction picker reuses the OUTKAST images instead of loading them again", async ({ page }) => {
  await richClient(page, { port: "" });
  const faceRequests = [];
  page.on("request", (request) => { if (/\/emoji\/outkast\/[a-f0-9-]+\.png/.test(request.url())) faceRequests.push(request.url()); });
  const loaded = (scope) => scope.locator(".outkast-grid img").first().evaluate((img) => img.complete && img.naturalWidth === 256);

  await page.locator("#note").focus();
  const tool = page.locator('.composer-toolbar [data-tool="emoji"]'), popover = page.locator("#composer-popover");
  await tool.click();
  await popover.locator('[data-emoji-kind="outkast"]').click();
  await expect.poll(() => loaded(popover)).toBe(true);
  await popover.locator(".emoji-search").fill("grin");
  await popover.locator(".outkast-grid img").first().evaluate((img) => { window.__keptFace = img; });
  await tool.click(); // close
  await expect(popover).toBeHidden();
  await tool.click(); // reopen
  await expect(popover.locator(".emoji-search")).toHaveValue("");
  await expect(popover.locator(".outkast-grid button")).toHaveCount(36);
  expect(await popover.locator(".outkast-grid img").first().evaluate((img) => img === window.__keptFace)).toBe(true);
  await tool.click();

  const note = page.locator("#feed .note").first(), picker = page.locator(".reaction-picker");
  await note.locator("[data-react]").hover();
  await page.locator("[data-react-expand]").click();
  await picker.locator('[data-emoji-kind="outkast"]').click();
  await expect.poll(() => loaded(picker)).toBe(true);
  await picker.locator(".outkast-grid img").first().evaluate((img) => { window.__keptReactionFace = img; });
  const before = faceRequests.length;
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await note.locator(".note-more summary").click();
  await note.locator("[data-react-menu]").click();
  await expect(picker.locator(".outkast-grid button")).toHaveCount(36);
  expect(await picker.locator(".outkast-grid img").first().evaluate((img) => img === window.__keptReactionFace)).toBe(true);
  expect(faceRequests.length).toBe(before);
});

test("custom mascot emoji in a note retain metadata after reload and render inline", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.locator("#note").focus();
  await page.locator('[data-tool="emoji"]').click();
  const browser = page.locator("#composer-popover");
  await browser.locator('[data-emoji-kind="outkast"]').click();
  const emoji = OUTKAST_EMOJI[12];
  await browser.locator(`[data-outkast-emoji="${emoji.shortcode}"]`).click();
  await expect(page.locator("#note")).toHaveValue(`:${emoji.shortcode}:`);
  await page.reload();
  await expect(page.locator("#note")).toHaveValue(`:${emoji.shortcode}:`);
  await page.locator("#publish").click();
  await expect.poll(async () => (await published(page)).filter((e) => e.kind === 1 && e.content === `:${emoji.shortcode}:`).length).toBe(1);
  const event = (await published(page)).find((e) => e.kind === 1 && e.content === `:${emoji.shortcode}:`);
  expect(event.tags).toContainEqual(["emoji", emoji.shortcode, emoji.url]);
  await expect(page.locator(`#feed [data-note-id="${event.id}"] img.custom-emoji`)).toHaveAttribute("src", emoji.path);
});

test("publishing the pack explicitly creates kind 30030 and links it in kind 10030", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.locator("#note").focus();
  await page.locator('[data-tool="emoji"]').click();
  const browser = page.locator("#composer-popover");
  await browser.locator('[data-emoji-kind="outkast"]').click();
  await browser.locator("[data-install-outkast]").click();
  await expect(browser.locator(".emoji-pack-status")).toContainText("pubblicato");
  const events = await published(page), pack = events.find((e) => e.kind === 30030), list = events.find((e) => e.kind === 10030);
  expect(pack.tags.filter((t) => t[0] === "emoji")).toHaveLength(132);
  expect(list.tags).toContainEqual(["a", `30030:${pack.pubkey}:outkast-faces`]);
});

test("the complete picker and mascot pages fit a 320px phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await richClient(page, { port: "" });
  const firstNote = page.locator("#feed .note").first();
  await firstNote.locator(".note-more summary").click();
  await firstNote.locator("[data-react-menu]").click();
  const picker = page.locator(".reaction-picker");
  await picker.locator('[data-emoji-kind="outkast"]').click();
  await picker.locator(".emoji-more").click();
  await expect(picker.locator(".outkast-grid button")).toHaveCount(72);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const box = await picker.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(320);
  await page.screenshot({ path: "artifacts/outkast-emoji-mobile.png", fullPage: true });
});
