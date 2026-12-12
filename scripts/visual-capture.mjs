// Visual capture for before/after comparison.
//   node scripts/visual-capture.mjs --url http://localhost:4275 --out docs/screenshots/after [--only home,thread]
// Serves nothing itself: point it at `vite preview` (or any static server) of a built dist/.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { richClient } from "../e2e/visual/rich-client.js";

const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const url = arg("url", "http://localhost:4275");
const out = arg("out", "docs/screenshots/after");
const only = arg("only", "")?.split(",").filter(Boolean);
mkdirSync(out, { recursive: true });

const sizes = {
  desktop: { width: 1440, height: 900 },
  wide: { width: 1920, height: 1080 },
  ultra: { width: 2560, height: 1440 },
  laptop: { width: 1024, height: 768 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
  small: { width: 360, height: 740 },
};

const go = async (page, hash) => {
  await page.evaluate((h) => (location.hash = h), hash);
  await page.waitForTimeout(450);
};
const settle = async (page, ms = 350) => {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})));
  });
  await page.waitForTimeout(ms);
};

// name, size, options, scenario(page, fixture)
const shots = [
  ["home", "desktop", {}, async () => {}],
  ["home-wide", "wide", {}, async () => {}],
  ["home-ultra", "ultra", {}, async () => {}],
  ["home-laptop", "laptop", {}, async () => {}],
  ["home-tablet", "tablet", {}, async () => {}],
  ["home-mobile", "mobile", {}, async () => {}],
  ["home-360", "small", {}, async () => {}],
  ["home-guest", "desktop", { login: false }, async () => {}],
  ["home-guest-mobile", "mobile", { login: false }, async () => {}],
  ["feed-scrolled", "desktop", {}, async (page) => { await page.mouse.wheel(0, 1400); await page.waitForTimeout(500); }],
  ["thread", "desktop", {}, async (page, f) => go(page, "#/thread/" + f.notes.long.id)],
  ["thread-mobile", "mobile", {}, async (page, f) => go(page, "#/thread/" + f.notes.long.id)],
  ["palette", "desktop", {}, async (page) => { await page.keyboard.press("Control+k"); await page.keyboard.type("nost"); await page.waitForTimeout(300); }],
  ["palette-mobile", "mobile", {}, async (page) => { await page.locator(".header-search").click(); await page.keyboard.type("sofia"); await page.waitForTimeout(300); }],
  ["lightbox", "desktop", {}, async (page) => { await page.locator(".note-gallery .media-frame").first().scrollIntoViewIfNeeded(); await page.waitForTimeout(800); await page.locator(".note-gallery .media-frame").nth(1).click(); await page.waitForTimeout(500); }],
  ["composer", "desktop", {}, async (page) => { const n = page.locator("#note"); await n.click(); await n.fill("Una nota in lavorazione, con la bozza che non deve andare persa."); }],
  ["composer-mobile", "mobile", {}, async (page) => { const n = page.locator("#note"); await n.click(); await n.fill("Una nota in lavorazione."); }],
  ["profile", "desktop", {}, async (page, f) => go(page, "#/profile/" + f.pub.contra)],
  ["profile-mobile", "mobile", {}, async (page, f) => go(page, "#/profile/" + f.pub.nadia)],
  ["search", "desktop", {}, async (page) => { await go(page, "#/discover"); }],
  ["search-mobile", "mobile", {}, async (page) => { await go(page, "#/discover"); }],
  ["messages", "desktop", {}, async (page) => { await go(page, "#/messages"); await page.waitForTimeout(2500); }],
  ["messages-chat", "desktop", {}, async (page) => { await go(page, "#/messages"); await page.waitForSelector(".conversation", { timeout: 8000 }).catch(() => {}); await page.locator(".conversation").first().click().catch(() => {}); await page.waitForTimeout(600); }],
  ["messages-mobile", "mobile", {}, async (page) => { await go(page, "#/messages"); await page.waitForSelector(".conversation", { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(400); }],
  ["notifications", "desktop", {}, async (page) => { await go(page, "#/notifications"); await page.waitForTimeout(700); }],
  ["bookmarks", "desktop", {}, async (page) => go(page, "#/bookmarks")],
  ["articles", "desktop", {}, async (page) => go(page, "#/articles")],
  ["polls", "desktop", {}, async (page) => go(page, "#/polls")],
  ["communities", "desktop", {}, async (page) => go(page, "#/communities")],
  ["settings", "desktop", {}, async (page) => go(page, "#/settings")],
  ["settings-mobile", "mobile", {}, async (page) => go(page, "#/settings")],
  ["settings-badge", "desktop", {}, async (page) => { await go(page, "#/settings"); await page.locator("#badge-gradient").scrollIntoViewIfNeeded(); await page.locator("#badge-gradient").check({ force: true }); await page.locator(".swatch").nth(3).click(); await page.waitForTimeout(250); }],
  ["settings-filters", "desktop", {}, async (page) => { await go(page, "#/settings"); await page.locator("#settings-tab-filters").click(); }],
  ["settings-preferences", "desktop", {}, async (page) => { await go(page, "#/settings"); await page.locator("#settings-tab-preferences").click(); }],
  ["relays", "desktop", {}, async (page) => go(page, "#/relays")],
  ["lightning", "desktop", {}, async (page) => go(page, "#/nwc")],
  ["light", "desktop", { theme: "light" }, async () => {}],
  ["light-mobile", "mobile", { theme: "light" }, async () => {}],
  ["oled", "desktop", { theme: "oled" }, async () => {}],
  ["oled-mobile", "mobile", { theme: "oled" }, async () => {}],
];

const browser = await chromium.launch();
const failures = [];
for (const [name, size, options, scenario] of shots) {
  if (only?.length && !only.includes(name)) continue;
  const context = await browser.newContext({
    viewport: sizes[size],
    baseURL: url,
    locale: "it-IT",
    timezoneId: "Europe/Rome",
    deviceScaleFactor: 1,
    serviceWorkers: "block",
    hasTouch: size === "mobile" || size === "small",
    isMobile: size === "mobile" || size === "small",
    reducedMotion: "no-preference",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    const fixture = await richClient(page, { port: url, ...options });
    await scenario(page, fixture);
    await settle(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(`${name.padEnd(18)} ${size.padEnd(8)} overflowX=${overflow}${errors.length ? "  ERRORS: " + errors.join(" | ") : ""}`);
  } catch (error) {
    failures.push(name);
    console.log(`${name.padEnd(18)} FAILED: ${String(error.message).split("\n")[0]}`);
  }
  await context.close();
}
await browser.close();
if (failures.length) console.log("\nFailed:", failures.join(", "));
