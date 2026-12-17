import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { finalizeEvent } from "nostr-tools";
import { richClient, FIXED_NOW, mediaFor } from "./visual/rich-client.js";

const now = Math.floor(FIXED_NOW / 1000);
const clip = readFileSync(new URL("./visual/first-frame.webm", import.meta.url));
test.use({ viewport: { width: 1440, height: 900 } });

test("notifications group reactions and reposts with stacked avatars, reaction chips and full-group read", async ({ page }) => {
  let targetNote;
  await richClient(page, {
    port: "",
    extra: (f) => {
      targetNote = finalizeEvent({
        kind: 1,
        created_at: now - 300,
        tags: [],
        content: "Galleria nella mia nota https://media.example/g1.png https://media.example/g2.png.",
      }, f.keys.nadia);
      return [
        targetNote,
        finalizeEvent({ kind: 7, created_at: now - 5, content: "+", tags: [["e", "0".repeat(64)], ["e", targetNote.id], ["p", f.pub.nadia]] }, f.keys.marco),
        finalizeEvent({ kind: 7, created_at: now - 4, content: "🔥", tags: [["e", targetNote.id], ["p", f.pub.nadia]] }, f.keys.sofia),
        finalizeEvent({ kind: 7, created_at: now - 3, content: "+", tags: [["e", targetNote.id], ["p", f.pub.nadia]] }, f.keys.contra),
        finalizeEvent({ kind: 6, created_at: now - 2, content: "", tags: [["e", targetNote.id], ["p", f.pub.nadia]] }, f.keys.marco),
        finalizeEvent({ kind: 6, created_at: now - 1, content: "", tags: [["e", targetNote.id], ["p", f.pub.nadia]] }, f.keys.sofia),
      ];
    },
    routes: async (route, url) => {
      if (url.hostname !== "media.example" || !/\/g[12]\.png$/.test(url.pathname)) return false;
      await route.fulfill({ contentType: "image/png", body: mediaFor("wide.png") });
      return true;
    },
  });

  await page.evaluate(() => location.hash = "#/notifications");
  const reactionRow = page.locator(`.notification-item[data-note-id="7:${targetNote.id}"]`);
  await expect(reactionRow).toBeVisible();
  await expect(reactionRow).toHaveClass(/notification-group/);
  await expect(reactionRow.locator(".notification-avatars .avatar")).toHaveCount(3);
  await expect(reactionRow.locator(".notification-reactions")).toContainText("❤️");
  await expect(reactionRow.locator(".notification-reactions")).toContainText("🔥");
  await expect(reactionRow.locator(".notification-person")).toContainText("hanno reagito");
  // Quoted target note renders its gallery, never raw image links.
  await expect(reactionRow.locator(".notification-quoted .note-gallery .media-frame")).toHaveCount(2);
  await expect(reactionRow.locator(".notification-quoted a")).toHaveCount(0);

  // Clicking a gallery image in the notification opens the lightbox without navigating away.
  await reactionRow.locator(".notification-quoted .note-gallery .media-frame").first().click();
  await expect(page.locator("dialog.lightbox")).toBeVisible();
  await expect(page.locator("dialog.lightbox figcaption")).toContainText("1 / 2");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/#\/notifications$/);

  const repostRow = page.locator(`.notification-item[data-note-id="6:${targetNote.id}"]`);
  await expect(repostRow).toBeVisible();
  await expect(repostRow.locator(".notification-avatars .avatar")).toHaveCount(2);
  await expect(repostRow.locator(".notification-person")).toContainText("hanno ripubblicato");

  // Marking the grouped row as read marks all events in the group as read.
  await reactionRow.locator("[data-read-notification]").click();
  await expect(reactionRow).not.toHaveClass(/unread/);
});

test("notes, article comments and notifications render image/video links as media and multi-media as galleries", async ({ page }) => {
  let articleId;
  await richClient(page, {
    port: "",
    extra: (f) => {
      const article = finalizeEvent({
        kind: 30023,
        created_at: now - 400,
        tags: [["d", "media-comments-test"], ["title", "Articolo con commenti media"]],
        content: "Corpo articolo.",
      }, f.keys.marco);
      articleId = article.id;
      const addr = `30023:${f.pub.marco}:media-comments-test`;
      const comment = finalizeEvent({
        kind: 1111,
        created_at: now - 50,
        tags: [
          ["A", addr],
          ["p", f.pub.nadia],
          ["imeta", "url https://media.example/c1.jpg", "m image/jpg", "dim 800x600"],
        ],
        content: "Commento con galleria https://media.example/c1.jpg, https://media.example/c2.mp4!",
      }, f.keys.sofia);
      return [article, comment];
    },
    routes: async (route, url) => {
      if (url.hostname !== "media.example") return false;
      if (url.pathname === "/c1.jpg") {
        await route.fulfill({ contentType: "image/png", body: mediaFor("wide.png") });
        return true;
      }
      if (url.pathname === "/c2.mp4") {
        await route.fulfill({ contentType: "video/webm", headers: { "Access-Control-Allow-Origin": "*" }, body: clip });
        return true;
      }
      return false;
    },
  });

  // In notifications: kind-1111 comment renders mixed image + video gallery and never raw links.
  await page.evaluate(() => location.hash = "#/notifications");
  const commentNotif = page.locator(".notification-item", { hasText: "Commento con galleria" }).first();
  await expect(commentNotif).toBeVisible();
  await expect(commentNotif.locator(".notification-preview .note-gallery")).toHaveAttribute("data-n", "2");
  await expect(commentNotif.locator(".notification-preview img.note-media")).toHaveCount(1);
  await expect(commentNotif.locator(".notification-preview video.note-media")).toHaveCount(1);
  await expect(commentNotif.locator(".notification-preview a")).toHaveCount(0);

  // Clicking the video inside the notification does not navigate away.
  await commentNotif.locator("video.note-media").click();
  await expect(page).toHaveURL(/#\/notifications$/);

  // Open the article and verify its comment also renders the mixed gallery without raw links.
  await commentNotif.locator("[data-open-notification]").click();
  const articleComment = page.locator("#article-comments .note", { hasText: "Commento con galleria" }).first();
  await expect(articleComment).toBeVisible();
  await expect(articleComment.locator(".note-gallery")).toHaveAttribute("data-n", "2");
  await expect(articleComment.locator("img.note-media")).toHaveCount(1);
  await expect(articleComment.locator("video.note-media")).toHaveCount(1);
  await expect(articleComment.locator("a")).toHaveCount(0);
  expect(articleId).toBeTruthy();
});

test("Seguiti tab opens dropdown from another tab and dismisses cleanly with Escape", async ({ page }) => {
  await richClient(page, { port: "" });
  await page.locator('#header-tabs [data-feed-mode="global"]').click();
  await expect(page.locator('#header-tabs [data-feed-mode="global"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('#header-tabs [data-feed-mode="following"]').click();
  await expect(page.locator('#header-tabs [data-feed-mode="following"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".following-menu")).toBeVisible();
  await expect(page.locator(".following-menu [role='menuitemradio']")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.locator(".following-menu")).toHaveCount(0);
  await expect(page.locator("#feed-scope")).toHaveCount(0);
});
