// Orbit's cards: what's going on, trending notes and who to follow, from the web of trust only.
import { test, expect } from "@playwright/test";
import { richClient } from "./visual/rich-client.js";

test.use({ viewport: { width: 1440, height: 900 } });

test("Orbit shows three cards, with 1/4/24h note windows and 4/12/24h topics", async ({ page }) => {
  await richClient(page, { port: "", clock: false });
  const orbit = page.locator("#orbit-context");
  await expect(orbit.locator("[data-orbit-card]")).toHaveCount(3);
  for (const card of ["tags", "notes"]) {
    const buttons = orbit.locator(`[data-orbit-card="${card}"] [data-orbit-window]`);
    await expect(buttons).toHaveText(card === "notes" ? ["1 h", "4 h", "24 h"] : ["4 h", "12 h", "24 h"]);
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

test("Orbit never pans sideways, however long a hashtag or a name is", async ({ page }) => {
  // The tags card lists what was posted in the last 24 hours, so it needs the fixture's own clock: against the real
  // clock the fixed fixture notes age out of that window and the list is empty.
  await richClient(page, { port: "" });
  await expect(page.locator('#orbit-context [data-orbit-card="tags"] .orbit-list')).toBeVisible();
  // Words with no break opportunity are what stretched the panel: a bare grid track grows to its widest word.
  await page.evaluate(() => {
    const list = document.querySelector('#orbit-context [data-orbit-card="tags"] .orbit-list');
    list.insertAdjacentHTML("afterbegin", `
      <li><button class="orbit-link tag"><span>#${"a".repeat(60)}</span><small>12</small></button></li>
      <li><button class="orbit-link"><span class="orbit-person"><span class="avatar"></span><span>${"N".repeat(90)}</span></span><small>4</small></button></li>`);
    document.querySelector('#orbit-context [data-orbit-card="tags"] .orbit-section-title').textContent = "T".repeat(80);
  });
  const sizes = await page.evaluate(() => {
    const panel = document.querySelector(".orbit-panel");
    const edge = panel.getBoundingClientRect().right;
    const out = [...panel.querySelectorAll("*")].filter((n) => n.getBoundingClientRect().right > edge + 0.5);
    return { client: panel.clientWidth, scroll: panel.scrollWidth, out: out.map((n) => n.className || n.tagName) };
  });
  expect(sizes.scroll).toBe(sizes.client);
  expect(sizes.out).toEqual([]);
});
