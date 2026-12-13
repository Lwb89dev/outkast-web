import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { richClient, png } from "./visual/rich-client.js";

test.use({ viewport: { width: 1440, height: 900 } });

// A magenta VP8 clip stands in for the fixture's "backstage.mp4" (Playwright's Chromium has no H.264).
const clip = readFileSync(new URL("./visual/first-frame.webm", import.meta.url));

test("a video shows its first frame once it is near the screen, and downloads nothing before that", async ({ page }) => {
  const requested = [];
  await richClient(page, {
    port: "",
    routes: async (route, url) => {
      if (url.hostname !== "media.example" || !url.pathname.endsWith("backstage.mp4")) return false;
      requested.push(route.request().headers().range || "full");
      await route.fulfill({ contentType: "video/webm", headers: { "Access-Control-Allow-Origin": "*" }, body: clip });
      return true;
    },
  });
  const video = page.locator("video.note-media").first();
  await expect(video).toHaveCount(1);
  await expect(video).toHaveAttribute("src", /backstage\.mp4#t=0\.001$/);
  // Far below the fold: still waiting, nothing requested.
  expect(await video.evaluate((el) => el.preload)).toBe("none");
  expect(requested).toEqual([]);

  await video.scrollIntoViewIfNeeded();
  await expect.poll(() => video.evaluate((el) => el.preload)).toBe("metadata");
  // HAVE_CURRENT_DATA: a decoded frame is available, so the box is no longer an empty rectangle.
  await expect.poll(() => video.evaluate((el) => el.readyState)).toBeGreaterThanOrEqual(2);
  expect(await video.evaluate((el) => el.videoWidth)).toBe(320);
  expect(await video.evaluate((el) => el.paused)).toBe(true);
  expect(await video.evaluate((el) => el.hasAttribute("data-preview"))).toBe(false);
  await page.screenshot({ path: "artifacts/outkast-video-first-frame.png" });
});

test("a picture detached while it is loading starts again when its page is put back", async ({ page }) => {
  let release, hits = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  const body = png(8, 8, () => [200, 120, 40]);
  await richClient(page, {
    port: "",
    routes: async (route, url) => {
      if (url.hostname !== "media.example" || url.pathname !== "/slow.png") return false;
      hits++;
      await gate;
      await route.fulfill({ contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body }).catch(() => {});
      return true;
    },
  });
  await page.evaluate(() => {
    const img = document.createElement("img");
    img.dataset.avatarSrc = "https://media.example/slow.png";
    img.alt = "";
    img.style.cssText = "position:fixed;top:0;left:0;width:24px;height:24px;z-index:99";
    document.body.append(img);
    window.__slow = img;
  });
  await expect.poll(() => hits).toBe(1); // the request is in flight
  await page.evaluate(() => window.__slow.remove()); // its page is left mid-load: the loader cancels it
  await expect.poll(() => page.evaluate(() => window.__slow.hasAttribute("src"))).toBe(false);
  await page.evaluate(() => document.body.append(window.__slow)); // and the page comes back
  await expect.poll(() => hits).toBe(2);
  release();
  await expect.poll(() => page.evaluate(() => window.__slow.dataset.loaded)).toBe("true");
});
