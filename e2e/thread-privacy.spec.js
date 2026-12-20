import { test, expect } from "@playwright/test";
import { isolatedClient, goTo } from "./helpers/client.js";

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
  await page.locator("#header-back").click();
  await expect(page).not.toHaveURL(/thread/);
  await expect(page.locator(".thread-note")).toHaveCount(0);
  await page.locator(`[data-note-id="${id}"]`).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".thread-selected")).toHaveAttribute(
    "data-note-id",
    id,
  );
  await page.locator("#login").click();
  // Connecting swaps in the account's own draft, so text typed while it is still going would be replaced.
  await expect(page.locator("#account-status")).toHaveText("Connesso", { timeout: 10000 });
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
  // Replying to a comment moves the composer under that comment and publishes a child of the comment, not the OP.
  const commentId = threadNotes[1];
  await page.locator(`[data-note-id="${commentId}"] [data-reply]`).click();
  await expect(page.locator("#thread-composer")).toHaveClass(/is-inline-reply/);
  await expect(page.locator("#reply-label")).toBeVisible();
  const positionedBelowComment = await page.evaluate((cid) => {
    const comment = document.querySelector(`[data-note-id="${cid}"]`);
    return comment?.nextElementSibling?.id === "thread-composer";
  }, commentId);
  expect(positionedBelowComment).toBe(true);
  await page.locator("#thread-composer #note").fill("Risposta diretta al commento");
  await page.locator("#thread-composer #note").press("Control+Enter");
  await expect
    .poll(() =>
      page.evaluate(
        ({ opId, cid }) =>
          window.__testPublished.some(
            (e) =>
              e.content === "Risposta diretta al commento" &&
              e.tags.some((t) => t[0] === "e" && t[1] === opId && t[3] === "root") &&
              e.tags.some((t) => t[0] === "e" && t[1] === cid && t[3] === "reply"),
          ),
        { opId: id, cid: commentId },
      ),
    )
    .toBe(true);
  const childReply = page.locator(".thread-note", { hasText: "Risposta diretta al commento" });
  await expect(childReply).toHaveAttribute("data-thread-depth", "2");
  await expect(page.locator("#thread-composer")).not.toHaveClass(/is-inline-reply/);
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

test("profile pictures load by default and the Privacy setting switches them off", async ({
  page,
}) => {
  const { requests, errors } = await isolatedClient(page, {
    avatars: true,
  });
  // No "load picture" button: pictures simply appear, from public HTTPS hosts only.
  await expect(page.locator("[data-avatar-image]").first()).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Carica immagine del profilo" }),
  ).toHaveCount(0);
  expect(
    requests.some((url) => url.startsWith("https://avatars.example/")),
  ).toBe(true);
  await goTo(page, "settings");
  await page.locator("#settings-tab-privacy").click();
  await expect(page.locator("#privacy-avatars")).toBeChecked();
  await page.locator("#privacy-avatars").uncheck();
  const avatarRequests = () => requests.filter((url) => url.startsWith("https://avatars.example/")).length;
  const before = avatarRequests();
  await page.locator('.nav[data-view="global"]').click();
  await expect(page.locator("[data-avatar-image]")).toHaveCount(0);
  await expect(page.locator("[data-avatar-key]").first()).toBeVisible();
  await page.waitForTimeout(400);
  expect(avatarRequests()).toBe(before);
  expect(errors).toEqual([]);
});

test("an oversized relay frame is dropped without disconnecting the relay, and navigation still works", async ({
  page,
}) => {
  const { errors } = await isolatedClient(page);
  await page.evaluate(() => window.__testRawFrames("x".repeat(300 * 1024)));
  await page.waitForTimeout(300);
  // One frame we refuse to parse must not take down every other subscription on that relay.
  expect(await page.evaluate(() => window.__testSocketClosures.filter((e) => e.code === 4009).length)).toBe(0);
  await goTo(page, "settings");
  await expect(page.locator("#page-title")).toHaveText("Impostazioni");
  expect(errors).toEqual([]);
});
