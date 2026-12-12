import { test, expect } from "@playwright/test";
import { isolatedClient } from "./helpers/client.js";

test("click and keyboard open a complete reply tree, including legacy branches", async ({
  page,
}) => {
  const { threadNotes, errors } = await isolatedClient(page, {
    thread: true,
    pow: 0,
  });
  const root = page.locator(".note").first();
  const id = await root.getAttribute("data-note-id");
  await root.locator("[data-bookmark]").click();
  await expect(page).not.toHaveURL(/thread/);
  await root.locator("p[data-user-content]").click();
  await expect(page).toHaveURL(new RegExp(`thread/${id}$`));
  await expect(page.locator(".thread-selected")).toHaveAttribute(
    "data-note-id",
    id,
  );
  await expect(page.locator(".thread-note")).toHaveCount(5);
  await expect(
    page.locator(`[data-note-id="${threadNotes[3]}"]`),
  ).toHaveAttribute("data-thread-depth", "3");
  await expect(page.locator("#feed")).toContainText("Secondo ramo");
  await page.screenshot({
    path: "artifacts/ui-thread-desktop.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.locator(".thread-back").click();
  await expect(page).not.toHaveURL(/thread/);
  await expect(page.locator(".thread-note")).toHaveCount(0);
  await page.locator(`[data-note-id="${id}"]`).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".thread-selected")).toHaveAttribute(
    "data-note-id",
    id,
  );
  await page.locator("#login").click();
  await page.locator("#note").fill("Una risposta dal thread");
  await page.locator("#note").press("Control+Enter");
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.__testPublished.some(
          (e) =>
            e.content === "Una risposta dal thread" &&
            e.tags.some((t) => t[0] === "e" && t[3] === "root"),
        ),
      ),
    )
    .toBe(true);
  await expect(page.locator("#feed")).toContainText("Una risposta dal thread");
  await expect(page.locator(".thread-note")).toHaveCount(6);
  await page.setViewportSize({ width: 320, height: 740 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "artifacts/ui-thread-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  expect(errors).toEqual([]);
});

test("disabled avatars make no requests; enabling them uses lazy native images without referrers", async ({ page }) => {
  const { requests, errors } = await isolatedClient(page, {
    avatars: true,
    privateAvatars: true,
  });
  await expect(page.locator("[data-avatar-image]")).toHaveCount(0);
  expect(requests).toEqual([]);
  await page.locator('.nav[data-view="settings"]').click();
  await page.locator("#privacy-avatars").check();
  await page.locator('.nav[data-view="global"]').click();
  const image = page.locator("[data-avatar-image]").first();
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute("src", /^https:\/\/avatars\.example\//);
  await expect(image).toHaveAttribute("loading", "lazy");
  await expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
  expect(requests.some((url) => url.startsWith("https://avatars.example/"))).toBe(true);
  await page.locator('.nav[data-view="settings"]').click();
  await page.locator("#privacy-avatars").uncheck();
  await page.locator('.nav[data-view="global"]').click();
  await expect(page.locator("[data-avatar-image]")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("oversized relay frames disconnect safely while local navigation still works", async ({
  page,
}) => {
  const { errors } = await isolatedClient(page);
  await page.evaluate(() => window.__testRawFrames("x".repeat(300 * 1024)));
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__testSocketClosures.filter((e) => e.code === 1009).length,
      ),
    )
    .toBeGreaterThan(0);
  await page.locator('.nav[data-view="settings"]').click();
  await expect(page.locator("#page-title")).toHaveText("Impostazioni");
  expect(errors).toEqual([]);
});
