import { test, expect } from "@playwright/test";
import { richClient } from "./visual/rich-client.js";

const openQuote = async (page, note) => {
  await note.locator("[data-repost]").click();
  await page.locator("[data-repost-quote]").click();
  await expect(page.locator(".quote-dialog[open]")).toBeVisible();
  return page.locator(".quote-dialog[open]");
};
const sentNotes = (page) => page.evaluate(() => [...new Map(window.__visualPublished.filter((e) => e.kind === 1).map((e) => [e.id, e])).values()]);

test("quote drafts, tools and focus stay separate from the page composer on desktop and mobile", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.locator("#note").fill("La bozza principale");
  const note = page.locator("#feed .note").first();
  let dialog = await openQuote(page, note);
  await dialog.locator("#quote-note").fill("Il commento della citazione");
  await dialog.locator('[data-tool="emoji"]').click();
  await dialog.locator(".emoji-search").fill("fuoco");
  await dialog.locator('[data-emoji="🔥"]').click();
  await expect(dialog.locator("#quote-note")).toHaveValue("Il commento della citazione🔥");
  await expect(page.locator("#note")).toHaveValue("La bozza principale");
  await dialog.locator("[data-quote-close]").click();
  dialog = await openQuote(page, note);
  await expect(dialog.locator("#quote-note")).toHaveValue("Il commento della citazione🔥");
  await page.screenshot({ path: "artifacts/quote-dialog-desktop.png" });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await expect(dialog.locator("#quote-publish")).toBeVisible();
  }
  await page.screenshot({ path: "artifacts/quote-dialog-mobile.png" });
  expect(await page.evaluate(() => {
    const ids = [...document.querySelectorAll("[id]")].map((n) => n.id);
    return ids.length === new Set(ids).size;
  })).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".quote-dialog")).toHaveCount(0);
  await expect(page.locator("#note")).toHaveValue("La bozza principale");
  expect(await sentNotes(page)).toHaveLength(0);
});

test("quoting from a thread publishes a quote without reply tags and preserves the reply draft", async ({ page }) => {
  const f = await richClient(page, { port: "" });
  await page.evaluate((id) => location.hash = "#/thread/" + id, f.notes.long.id);
  const selected = page.locator(".thread-selected");
  await expect(selected).toBeVisible();
  await page.locator("#note").fill("La risposta da conservare");
  const dialog = await openQuote(page, selected);
  await dialog.locator("#quote-note").fill("Il mio commento citato");
  await dialog.locator("#quote-publish").click();
  await expect(page.locator(".quote-dialog")).toHaveCount(0);
  await expect.poll(async () => (await sentNotes(page)).length).toBe(1);
  const [event] = await sentNotes(page);
  expect(event.content).toMatch(/^Il mio commento citato\n\nnostr:nevent1/);
  expect(event.tags.some((t) => t[0] === "q" && t[1] === f.notes.long.id)).toBe(true);
  expect(event.tags.some((t) => t[0] === "e")).toBe(false);
  await expect(page.locator("#note")).toHaveValue("La risposta da conservare");
});

test("a failed quote stays open with its comment and can be retried", async ({ page }) => {
  await richClient(page, { port: "" });
  const dialog = await openQuote(page, page.locator("#feed .note").first());
  await dialog.locator("#quote-note").fill("Da riprovare");
  await page.evaluate(() => {
    window.__savedQuoteSigner = window.__visualSign;
    window.__visualSign = () => Promise.reject(new Error("Signer non disponibile"));
  });
  await dialog.locator("#quote-publish").click();
  await expect(dialog.locator('[role="alert"]')).toContainText("Signer non disponibile");
  await expect(dialog.locator("#quote-note")).toHaveValue("Da riprovare");
  await page.evaluate(() => window.__visualSign = window.__savedQuoteSigner);
  await dialog.locator("#quote-publish").click();
  await expect(page.locator(".quote-dialog")).toHaveCount(0);
  expect(await sentNotes(page)).toHaveLength(1);
});

test("cancelling while the signer is pending preserves the quote without sending it", async ({ page }) => {
  await richClient(page, { port: "" });
  const dialog = await openQuote(page, page.locator("#feed .note").first());
  await dialog.locator("#quote-note").fill("Citazione da conservare");
  await page.evaluate(() => {
    const sign = window.__visualSign;
    window.__visualSign = async (...args) => {
      window.__quoteSignStarted = true;
      await new Promise((resolve) => { window.__releaseQuoteSigner = resolve; });
      return sign(...args);
    };
  });
  await dialog.locator("#quote-publish").click();
  await expect.poll(() => page.evaluate(() => window.__quoteSignStarted)).toBe(true);
  await dialog.locator("[data-quote-cancel-publish]").click();
  await page.evaluate(() => window.__releaseQuoteSigner());
  await expect(dialog.locator('[role="alert"]')).toContainText("Pubblicazione annullata");
  await expect(dialog.locator("#quote-note")).toHaveValue("Citazione da conservare");
  await expect(dialog.locator("#quote-publish")).toBeEnabled();
  expect(await sentNotes(page)).toHaveLength(0);
});

test("a quote can be scheduled without clearing or publishing the main draft", async ({ page }) => {
  const f = await richClient(page, { port: "" });
  await page.locator("#note").fill("La bozza da lasciare qui");
  const dialog = await openQuote(page, page.locator("#feed .note").first());
  await dialog.locator("#quote-note").fill("Commento programmato");
  await dialog.locator('[data-tool="schedule"]').click();
  await dialog.locator('[data-in="60"]').click();
  await dialog.locator("#quote-schedule-set").click();
  await expect(dialog.locator("#quote-publish")).toHaveText("Programma");
  await dialog.locator("#quote-publish").click();
  await expect(page.locator(".quote-dialog")).toHaveCount(0);
  await expect(page.locator("#note")).toHaveValue("La bozza da lasciare qui");
  const queued = await page.evaluate((owner) => JSON.parse(localStorage.getItem("outkast-scheduled:" + owner)), f.pub.nadia);
  expect(queued).toHaveLength(1);
  expect(queued[0].template.content).toMatch(/^Commento programmato\n\nnostr:nevent1/);
  expect(queued[0].template.tags.some((t) => t[0] === "q")).toBe(true);
  expect(await sentNotes(page)).toHaveLength(0);
});
