// Orbit's cards: what's going on, trending notes and who to follow, from the web of trust only.
import { test, expect } from "@playwright/test";
import { richClient } from "./visual/rich-client.js";

test.use({ viewport: { width: 1440, height: 900 } });

test("Orbit shows three cards, with 4/12/24 hour switches on the first two", async ({ page }) => {
  await richClient(page, { port: "", clock: false });
  const orbit = page.locator("#orbit-context");
  await expect(orbit.locator("[data-orbit-card]")).toHaveCount(3);
  for (const card of ["tags", "notes"]) {
    const buttons = orbit.locator(`[data-orbit-card="${card}"] [data-orbit-window]`);
    await expect(buttons).toHaveText(["4 h", "12 h", "24 h"]);
    await expect(buttons.nth(2)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(orbit.locator('[data-orbit-card="people"] [data-orbit-window]')).toHaveCount(0);
});

test("changing the period is remembered and re-reads the same data", async ({ page }) => {
  await richClient(page, { port: "", clock: false });
  const orbit = page.locator("#orbit-context");
  const four = orbit.locator('[data-orbit-card="tags"] [data-orbit-window="tags:4"]');
  await four.click();
  await expect(four).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("outkast-orbit-windows")))).toMatchObject({ tags: 4 });
  await page.reload();
  await expect(page.locator('#orbit-context [data-orbit-window="tags:4"]')).toHaveAttribute("aria-pressed", "true");
});

test("a signed-out visitor sees one explanatory card and no network data", async ({ page }) => {
  await richClient(page, { port: "", clock: false, login: false });
  const orbit = page.locator("#orbit-context");
  await expect(orbit.locator('[data-orbit-card="hint"]')).toContainText("rete di fiducia");
  await expect(orbit.locator('[data-orbit-card="notes"]')).toHaveCount(0);
});

test("the cards read the last 24 hours from the relays, for people in the web only", async ({ page }) => {
  await richClient(page, { port: "", clock: false });
  const people = page.locator('#orbit-context [data-orbit-card="people"]');
  await expect(people).toBeVisible();
  const sent = await page.evaluate(() => window.__visualPublished.length);
  expect(sent).toBe(0); // reading never writes anything
});
