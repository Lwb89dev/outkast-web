// Adversarial check against a built dist/ served by `vite preview`:
//   node scripts/stress-check.mjs --url http://127.0.0.1:4276 [--out docs/screenshots/after]
// Loads a feed full of hostile profiles/notes and asserts that nothing executes, nothing overflows
// horizontally at phone/tablet/desktop widths, no request reaches a private or non-HTTPS address,
// and no raw public key (npub1…/nprofile1…) is ever visible. Screenshots are kept for human review.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { richClient, buildFixture } from "../e2e/visual/rich-client.js";

const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const url = arg("url", "http://127.0.0.1:4276");
const out = arg("out", "docs/screenshots/after");
mkdirSync(out, { recursive: true });
const FORBIDDEN = /^(?:http:|https?:\/\/(?:localhost|127\.|10\.|192\.168\.|169\.254\.|\[))|^javascript:|^data:/i;
const widths = [320, 390, 768, 1024, 1440, 2560];
const problems = [];
const browser = await chromium.launch();

for (const width of widths) {
  const context = await browser.newContext({
    viewport: { width, height: width < 800 ? 844 : 900 }, baseURL: url, locale: "it-IT", timezoneId: "Europe/Rome",
    serviceWorkers: "block", hasTouch: width < 800, isMobile: width < 800,
  });
  const page = await context.newPage();
  const errors = [], requested = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { problems.push(`${width}: a JS dialog opened (${d.message()})`); d.dismiss(); });
  page.on("request", (r) => { if (!r.url().startsWith(url)) requested.push(r.url()); });
  const fixture = await richClient(page, { port: url, stress: true });
  const check = async (label) => {
    await page.waitForTimeout(600);
    const state = await page.evaluate(() => ({
      pwned: window.__pwned,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      text: document.body.innerText,
      scripts: document.querySelectorAll("#content script, #content [onerror], #content [onclick], #content a[href^='javascript:']").length,
      // Elements that really poke out: not inside a scroller/clipper and not inside a closed <details>.
      wide: [...document.querySelectorAll("#content *")].filter((el) => {
        if (el.getBoundingClientRect().right <= window.innerWidth + 1) return false;
        if (el.closest("details:not([open])") && !el.matches("summary, summary *")) return false;
        for (let p = el; p && p !== document.body; p = p.parentElement) {
          const style = getComputedStyle(p);
          if (style.position === "fixed" || /(auto|scroll|hidden|clip)/.test(style.overflowX)) return false;
        }
        return true;
      }).length,
    }));
    if (state.pwned !== undefined) problems.push(`${width} ${label}: injected code ran (__pwned=${state.pwned})`);
    if (state.overflow > 0) problems.push(`${width} ${label}: horizontal overflow ${state.overflow}px`);
    if (state.scripts) problems.push(`${width} ${label}: ${state.scripts} active elements injected`);
    if (state.wide) problems.push(`${width} ${label}: ${state.wide} elements poke out of the viewport`);
    if (/npub1[023456789acdefghjklmnpqrstuvwxyz]{58}|nprofile1[023456789acdefghjklmnpqrstuvwxyz]{58,}/.test(state.text)) problems.push(`${width} ${label}: raw public key visible`);
  };
  await check("home");
  await page.screenshot({ path: `${out}/stress-home-${width}.png` });
  if ([390, 1440].includes(width)) {
    await page.mouse.wheel(0, 1500); await check("home-scrolled");
    await page.screenshot({ path: `${out}/stress-home-scrolled-${width}.png` });
    await page.evaluate((h) => (location.hash = h), "#/profile/" + fixture.pub.mallory);
    await check("hostile-profile");
    await page.screenshot({ path: `${out}/stress-profile-${width}.png` });
    await page.evaluate((h) => (location.hash = h), "#/thread/" + fixture.notes.stressRoot.id);
    await check("deep-thread");
    await page.screenshot({ path: `${out}/stress-thread-${width}.png` });
    await page.evaluate(() => (location.hash = "#/notifications"));
    await check("notifications");
  }
  for (const request of requested) if (FORBIDDEN.test(request)) problems.push(`${width}: forbidden request ${request.slice(0, 80)}`);
  if (errors.length) problems.push(`${width}: page errors ${errors.join(" | ")}`);
  console.log(`${String(width).padEnd(5)} done  (${requested.length} external requests)`);
  await context.close();
}
await browser.close();
if (problems.length) {
  console.log("\nPROBLEMS:\n- " + [...new Set(problems)].join("\n- "));
  process.exitCode = 1;
} else console.log("\nstress check: no problems");
