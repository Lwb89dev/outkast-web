import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { finalizeEvent, nip19 } from "nostr-tools";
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

test("inline quoted notes fetch and render as framed quote cards instead of bare links, and composer hover keeps sidebar isolated", async ({ page }) => {
  let quoted, quoting;
  await richClient(page, {
    port: "",
    extra: (f) => {
      quoted = finalizeEvent({
        kind: 1,
        created_at: now - 500,
        tags: [],
        content: "Contenuto originale del post citato",
      }, f.keys.mallory);
      quoting = finalizeEvent({
        kind: 1,
        created_at: now - 10,
        tags: [],
        content: "Ottima osservazione nostr:" + nip19.neventEncode({ id: quoted.id }),
      }, f.keys.marco);
      return [quoted, quoting];
    },
  });

  const row = page.locator(`#feed .note[data-note-id="${quoting.id}"]`);
  await expect(row).toBeVisible();
  await expect(row.locator(".quote-card")).toBeVisible();
  await expect(row.locator(".quote-card")).toContainText("Contenuto originale del post citato");
  await expect(row.locator("a.nostr-reference")).toHaveCount(0);

  // Composer has no redundant backdrop-filter and sidebar keeps its own compositing layer.
  await page.locator("#note").hover();
  const styles = await page.evaluate(() => ({
    composerBackdrop: getComputedStyle(document.querySelector(".composer")).backdropFilter,
    sidebarIsolation: getComputedStyle(document.querySelector(".sidebar")).isolation,
    textareaTransition: getComputedStyle(document.querySelector(".composer textarea")).transitionDuration,
  }));
  expect(styles.composerBackdrop).toBe("none");
  expect(styles.sidebarIsolation).toBe("isolate");
  expect(styles.textareaTransition).toBe("0s");
});

test("returning to Home from a note via the Home button keeps the feed unrefreshed and restores scroll position", async ({ page }) => {
  const f = await richClient(page, {
    port: "",
    clock: false,
    extra: (fx) =>
      Array.from({ length: 18 }, (_, i) =>
        finalizeEvent({
          kind: 1,
          created_at: Math.floor(Date.now() / 1000) - 600 - i * 30,
          tags: [],
          content: `Nota di scorrimento numero ${i + 1} per testare la posizione della home`,
        }, fx.keys.marco),
      ),
  });
  await expect(page.locator("#feed .note[data-note-id]").nth(10)).toBeVisible();
  await page.waitForTimeout(3200);
  await page.evaluate(() => window.scrollTo(0, 650));
  const beforeScroll = await page.evaluate(() => Math.round(window.scrollY));
  expect(beforeScroll).toBeGreaterThanOrEqual(400);

  // Open a note near the scrolled viewport.
  await page.locator("#feed .note[data-note-id]").nth(6).locator("p[data-user-content]").click();
  await expect(page).toHaveURL(/#\/thread\//);

  // Deliver a fresh note while reading the thread: clicking Home must NOT refresh it in.
  const fresh = finalizeEvent({
    kind: 1,
    created_at: Math.floor(Date.now() / 1000),
    tags: [],
    content: "ARRIVATA-MENTRE-NEL-THREAD",
  }, f.keys.marco);
  await page.evaluate((events) => window.__visualDeliver(events), [fresh]);

  await page.locator('.sidebar .nav[data-view="global"]').click();
  await expect(page.locator("#feed")).not.toContainText("ARRIVATA-MENTRE-NEL-THREAD");
  await expect(page.locator("#feed-new")).toBeVisible();
  await expect.poll(() => page.evaluate(() => Math.abs(window.scrollY - 650))).toBeLessThan(80);
});

test("multi-image galleries scroll horizontally in a single row like Twitter/X", async ({ page }) => {
  let multi;
  await richClient(page, {
    port: "",
    extra: (f) => {
      multi = finalizeEvent({
        kind: 1,
        created_at: now - 5,
        tags: [],
        content: "Quattro scatti https://media.example/h1.png https://media.example/h2.png https://media.example/h3.png https://media.example/h4.png",
      }, f.keys.marco);
      return [multi];
    },
    routes: async (route, url) => {
      if (url.hostname !== "media.example" || !/\/h[1-4]\.png$/.test(url.pathname)) return false;
      await route.fulfill({ contentType: "image/png", body: mediaFor("wide.png") });
      return true;
    },
  });

  const row = page.locator(`#feed .note[data-note-id="${multi.id}"]`);
  const track = row.locator(".note-gallery");
  await expect(track).toBeVisible();
  await expect(track.locator(".media-frame")).toHaveCount(4);

  const layout = await track.evaluate((el) => {
    const boxes = [...el.querySelectorAll(".media-frame")].map((f) => {
      const r = f.getBoundingClientRect();
      return { top: Math.round(r.top), left: Math.round(r.left) };
    });
    return { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, boxes };
  });
  expect(layout.scrollWidth).toBeGreaterThan(layout.clientWidth);
  // Every image sits on the same horizontal row, strictly to the right of the previous one.
  for (let i = 1; i < layout.boxes.length; i++) {
    expect(Math.abs(layout.boxes[i].top - layout.boxes[0].top)).toBeLessThanOrEqual(2);
    expect(layout.boxes[i].left).toBeGreaterThan(layout.boxes[i - 1].left);
  }

  // Clicking the next arrow scrolls horizontally without navigating away from the feed.
  const next = row.locator(".gallery-next");
  await expect(next).toBeVisible();
  await next.click();
  await expect.poll(() => track.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect(page).not.toHaveURL(/#\/thread\//);
});

test("scrolling Home immediately locks the list so incoming notes never reload or drop posts mid-scroll", async ({ page }) => {
  const f = await richClient(page, {
    port: "",
    clock: false,
    extra: (fx) =>
      Array.from({ length: 16 }, (_, i) =>
        finalizeEvent({
          kind: 1,
          created_at: Math.floor(Date.now() / 1000) - 500 - i * 20,
          tags: [],
          content: `Post stabile #${i + 1} durante lo scrolling della home`,
        }, fx.keys.marco),
      ),
  });
  await expect(page.locator("#feed .note[data-note-id]").nth(8)).toBeVisible();
  // Scroll immediately without waiting for the 3.5s settle timer.
  await page.evaluate(() => window.scrollTo(0, 420));
  // The fixture holds a note its author deleted: it leaves the list whenever the deletion arrives, which may be
  // before or after this snapshot. That removal is wanted; every other note must stay put.
  const deleted = f.notes.deleted.id;
  const beforeIds = (await page.locator("#feed .note[data-note-id]").evaluateAll((els) => els.map((e) => e.dataset.noteId)))
    .filter((id) => id !== deleted);
  // Deliver a burst of fresh notes while scrolled: none may displace or reload the feed.
  const burst = Array.from({ length: 5 }, (_, i) =>
    finalizeEvent({
      kind: 1,
      created_at: Math.floor(Date.now() / 1000) - i,
      tags: [],
      content: `BURST-LIVE-${i}`,
    }, f.keys.marco),
  );
  await page.evaluate((events) => window.__visualDeliver(events), burst);
  await page.waitForTimeout(800);
  const afterIds = await page.locator("#feed .note[data-note-id]").evaluateAll((els) => els.map((e) => e.dataset.noteId));
  expect(afterIds).not.toContain(deleted);
  expect(afterIds.slice(0, beforeIds.length)).toEqual(beforeIds);
  await expect(page.locator("#feed")).not.toContainText("BURST-LIVE-0");
  await expect(page.locator("#feed-new")).toBeVisible();
});

test("hovering the reaction button opens a compact emoji strip with a 3-dots button to expand the full picker", async ({ page }) => {
  await richClient(page, { port: "" });
  const note = page.locator("#feed .note").first();
  await note.locator("[data-react]").hover();
  const picker = page.locator(".reaction-picker");
  await expect(picker).toBeVisible();
  await expect(picker).toHaveClass(/reaction-picker-compact/);
  await expect(picker.locator("[data-react-unicode]")).toHaveCount(6);
  await expect(picker.locator(".reaction-controls")).toHaveCount(0);
  await picker.locator("[data-react-expand]").click();
  await expect(picker).not.toHaveClass(/reaction-picker-compact/);
  await expect(picker.locator(".reaction-controls")).toBeVisible();
  await expect(picker.locator(".reaction-results")).toBeVisible();
});

test("clicking the heart toggles the heart reaction directly without opening the picker; sidebar stays fully expanded", async ({ page }) => {
  await richClient(page, { port: "" });
  const note = page.locator("#feed .note").first();
  const heart = note.locator("[data-react]");
  await heart.click();
  await expect(page.locator(".reaction-picker")).toHaveCount(0);
  await expect(heart).toHaveAttribute("aria-pressed", "true");
  const reactions = await page.evaluate(() => [...new Map(window.__visualPublished.filter((e) => e.kind === 7).map((e) => [e.id, e])).values()]);
  expect(reactions).toHaveLength(1);
  expect(reactions[0].content).toBe("+");
  await heart.click();
  await expect(heart).toHaveAttribute("aria-pressed", "false");

  // Left sidebar has no "Altro" collapse toggle and shows all 12 destinations directly.
  await expect(page.locator(".sidebar .rail-more")).toHaveCount(0);
  await expect(page.locator(".sidebar .rail-nav .nav")).toHaveCount(12);
  await expect(page.locator('.sidebar .nav[data-view="settings"]')).toBeVisible();
});

test("YouTube links and paired thumbnail URLs render a single video preview card with thumbnail", async ({ page }) => {
  let ytNote;
  await richClient(page, {
    port: "",
    extra: (f) => {
      ytNote = finalizeEvent({
        kind: 1,
        created_at: now - 3,
        tags: [],
        content: "Video nuovo https://youtu.be/dQw4w9WgXcQ https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
      }, f.keys.marco);
      return [ytNote];
    },
    routes: async (route, url) => {
      if (url.hostname !== "i.ytimg.com") return false;
      await route.fulfill({ contentType: "image/png", body: mediaFor("wide.png") });
      return true;
    },
  });
  const row = page.locator(`#feed .note[data-note-id="${ytNote.id}"]`);
  const card = row.locator("a.video-card");
  await expect(card).toBeVisible();
  await expect(card.locator("img.note-media")).toHaveAttribute("src", "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
  await expect(row.locator("p a:not(.video-card)")).toHaveCount(0);
});

test("a long notification history mounts one page of rows and reveals the rest without asking the relays", async ({ page }) => {
  let replies = [];
  await richClient(page, {
    port: "",
    extra: (f) => {
      const authors = [f.keys.marco, f.keys.sofia, f.keys.contra];
      // Mentions are never grouped: one row each.
      replies = Array.from({ length: 150 }, (_, i) =>
        finalizeEvent({ kind: 1, created_at: now - 100 - i, tags: [["p", f.pub.nadia]], content: `menzione ${i}` }, authors[i % 3]));
      return replies;
    },
  });
  await page.evaluate(() => location.hash = "#/notifications");
  await page.locator("#notification-filter [data-notification-filter=mentions]").click();
  const rows = page.locator(".notification-item");
  await expect(rows).toHaveCount(60);
  await expect(rows.first()).toContainText("menzione 0");
  const olderPages = () => page.evaluate(() => window.__visualRequests.filter((r) => r.filters.some((f) => f["#p"] && f.until)).length);
  const requests = await olderPages();
  const older = page.locator("#notification-older");
  await expect(older).toHaveText("Mostra altre");
  await older.click();
  await expect(rows).toHaveCount(120);
  // Scrolling near the end mounts the next rows already received.
  await older.scrollIntoViewIfNeeded();
  // Every mention is mounted now (the fixture adds a couple of its own).
  await expect(rows.filter({ hasText: "menzione 149" })).toHaveCount(1);
  expect(await rows.count()).toBeLessThan(180);
  await expect(older).toHaveText("Carica precedenti");
  expect(await olderPages()).toBe(requests);
});

test("history a slow relay delivers late takes its place in time; only newer arrivals wait behind the button", async ({ page }) => {
  const f = await richClient(page, { port: "" });
  await page.evaluate(() => location.hash = "#/notifications");
  await page.locator("#notification-filter [data-notification-filter=mentions]").click();
  const rows = page.locator(".notification-item");
  await expect(rows.first()).toBeVisible();
  await page.waitForTimeout(300);
  const fresh = page.locator("#notification-new");
  await expect(fresh).toBeHidden();
  const late = finalizeEvent({ kind: 1, created_at: now - 86400 * 3, tags: [["p", f.pub.nadia]], content: "storico in ritardo" }, f.keys.marco);
  await page.evaluate((batch) => window.__visualDeliver(batch), [late]);
  await expect(rows.filter({ hasText: "storico in ritardo" })).toHaveCount(1);
  await expect(fresh).toBeHidden();
  const newer = finalizeEvent({ kind: 1, created_at: now + 60, tags: [["p", f.pub.nadia]], content: "davvero nuova" }, f.keys.sofia);
  await page.evaluate((batch) => window.__visualDeliver(batch), [newer]);
  await expect(fresh).toHaveText("Mostra 1 nuove notifiche");
  await expect(rows.filter({ hasText: "davvero nuova" })).toHaveCount(0);
  await fresh.click();
  await expect(rows.first()).toContainText("davvero nuova");
});
