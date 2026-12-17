import { test, expect } from "@playwright/test";
import { finalizeEvent } from "nostr-tools";
import { richClient, FIXED_NOW } from "./visual/rich-client.js";

test("notes and replies loads an unfollowed parent's note and connects it above the reply", async ({ page }) => {
  let parent, reply;
  await richClient(page, { port: "", authorReplies: true, extra: (f) => {
    parent = finalizeEvent({ kind: 1, created_at: FIXED_NOW / 1000 - 200,
      tags: [["e", "a".repeat(64), "", "mention"]], content: "La nota di origine da recuperare" }, f.keys.mallory);
    reply = finalizeEvent({ kind: 1, created_at: FIXED_NOW / 1000 - 60,
      tags: [["e", parent.id, "", "root"], ["e", parent.id, "", "reply"], ["p", parent.pubkey]], content: "La risposta nella timeline" }, f.keys.contra);
    const follows = finalizeEvent({ kind: 3, created_at: FIXED_NOW / 1000 - 20,
      tags: Object.entries(f.pub).filter(([name]) => !["mallory", "nadia"].includes(name)).map(([, key]) => ["p", key]), content: "" }, f.keys.nadia);
    return [follows, parent, reply];
  } });
  await page.locator('.sidebar [data-view="following"]').click();
  await expect(page.locator("#feed-scope")).toHaveCount(0);
  await expect(page.locator("#feed")).not.toContainText(reply.content);
  await page.locator('#header-tabs [data-feed-mode="following"]').click();
  await page.locator('.following-menu [data-following-replies="true"]').click();
  const pair = page.locator(`[data-note-id="conversation:${reply.id}"]`);
  await expect(pair.locator(":scope > .note")).toHaveCount(2);
  await expect(pair.locator(":scope > .note").first()).toHaveAttribute("data-note-id", parent.id);
  await expect(pair.locator(":scope > .note").last()).toHaveAttribute("data-note-id", reply.id);
  await expect(pair.locator(".conversation-reply .thread-context")).toContainText("In risposta a");
  await expect.poll(() => page.evaluate((id) => window.__visualRequests.some((r) => r.filters.some((f) => f.ids?.includes(id))), parent.id)).toBe(true);
  const line = await pair.locator(".conversation-parent .note-rail").evaluate((rail) => {
    const style = getComputedStyle(rail, "::after");
    return { width: style.width, height: style.height };
  });
  expect(line.width).toBe("2px");
  expect(parseFloat(line.height)).toBeGreaterThan(0);
  await pair.locator(".conversation-parent [data-reply]").click();
  await expect(page.locator("#reply-label")).toBeVisible();
  await pair.locator(".conversation-parent [data-react]").hover();
  await expect(page.locator(".reaction-picker")).toBeVisible();
  await page.locator('.reaction-quick [data-react-unicode="🔥"]').click();
  await expect(pair.locator(".conversation-parent .reaction-symbol")).toHaveText("🔥");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: "artifacts/timeline-conversation-mobile.png", fullPage: true });
  await pair.locator(".conversation-parent p[data-user-content]").click();
  await expect(page).toHaveURL(new RegExp(`thread/${parent.id}$`));
});
