import { test, expect } from "@playwright/test";
import { richClient } from "./visual/rich-client.js";

test.use({ viewport: { width: 1440, height: 900 } });
const published = (page) => page.evaluate(() => [...new Map(window.__visualPublished.map((e) => [e.id, e])).values()]);

test("Long-form is a tab of Home, after Tendenze, and lists the articles", async ({ page }) => {
  await richClient(page, { port: "" });
  const tabs = page.locator("#header-tabs .feed-tabs button");
  await expect(tabs).toHaveText(["Seguiti", "Per te", "Web of Trust", "Tendenze", "Long-form"]);
  await tabs.nth(4).click();
  await expect(page.locator("#header-tabs [data-feed-mode='articles']")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#page-title")).toHaveText("Articoli");
  await expect(page.locator('.sidebar .nav[data-view="articles"]')).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#social-main .social-card").first()).toContainText("Un altro modo di stare in rete");
  expect(await page.evaluate(() => location.hash)).toBe("#/articles");
  // The strip is still there to go back to the notes.
  await page.locator("#header-tabs [data-feed-mode='trending']").click();
  await expect(page.locator("#feed")).toBeVisible();
  await expect(page.locator("#header-tabs [data-feed-mode='trending']")).toHaveAttribute("aria-pressed", "true");
});

test("the composer's Long form button opens the editor with what was typed, and publishes a kind 30023 with its cover", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.locator("#note").fill("Un primo paragrafo scritto nel composer.");
  await page.locator("#note").focus();
  const tool = page.locator('.composer-toolbar [data-tool="longform"]');
  // It follows the schedule button.
  expect(await page.locator(".composer-toolbar > button").evaluateAll((els) => els.map((b) => b.dataset.tool))).toEqual(["media", "gif", "poll", "emoji", "schedule", "longform"]);
  await tool.click();
  const editor = page.locator("#social-editor");
  await expect(editor).toBeVisible();
  await expect(editor.locator("textarea[name=content]")).toHaveValue("Un primo paragrafo scritto nel composer.");
  await expect(page.locator("#note")).toHaveCount(0); // the editor replaced the Home page
  await editor.locator("input[name=title]").fill("Il mio articolo");
  await editor.locator("input[name=image]").fill("http://media.example/insicuro.png");
  await editor.locator("button", { hasText: "Pubblica" }).click();
  await expect(editor.locator(".social-status")).toContainText("Copertina");
  expect((await published(page)).filter((e) => e.kind === 30023)).toHaveLength(0);
  await editor.locator("input[name=image]").fill("https://media.example/cover-a.png");
  await editor.locator("button", { hasText: "Pubblica" }).click();
  await expect.poll(async () => (await published(page)).filter((e) => e.kind === 30023).length).toBe(1);
  const article = (await published(page)).find((e) => e.kind === 30023);
  expect(article.content).toBe("Un primo paragrafo scritto nel composer.");
  expect(article.tags).toContainEqual(["title", "Il mio articolo"]);
  expect(article.tags).toContainEqual(["image", "https://media.example/cover-a.png"]);
});

test("Long form with an empty composer opens an empty editor, and a reply composer does not offer it", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.locator("#note").focus();
  await page.locator('.composer-toolbar [data-tool="longform"]').click();
  await expect(page.locator("#social-editor textarea[name=content]")).toHaveValue("");
  await page.locator('.sidebar .nav[data-view="global"]').click();
  await page.locator(".note[data-note-id] p").first().click();
  await expect(page.locator("#thread-composer")).toBeVisible();
  await page.locator("#thread-composer #note").focus();
  await expect(page.locator("#thread-composer .composer-toolbar [data-tool='schedule']")).toBeVisible();
  await expect(page.locator("#thread-composer [data-tool='longform']")).toHaveCount(0);
});
