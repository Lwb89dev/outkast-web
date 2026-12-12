// Profile pictures, profile tabs, saved items from other apps, the zap QR and error state, custom emoji reactions.
// Rich deterministic fixture: mock relays, local signer, synthetic media, no real network.
import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { finalizeEvent, nip44 } from "nostr-tools";
import { richClient, FIXED_NOW } from "./visual/rich-client.js";
import { invoiceFixture } from "../tests/fixtures/invoice.js";

const NOW = FIXED_NOW / 1000;
const open = async (page, hash) => {
  await page.evaluate((h) => (location.hash = h), hash);
  await page.waitForTimeout(500);
};
const published = (page, kind) =>
  page.evaluate((k) => [...new Map(window.__visualPublished.filter((e) => e.kind === k).map((e) => [e.id, e])).values()], kind);

test.use({ viewport: { width: 1440, height: 900 } });

test("a profile picture opens enlarged, on the profile and from the hover card", async ({ page }) => {
  const f = await richClient(page, { port: "" });
  await open(page, "#/profile/" + f.pub.contra);
  const zoom = page.locator(".profile-identity .avatar-zoom");
  await expect(zoom).toBeVisible();
  await zoom.click();
  const box = page.locator("dialog.lightbox[open]");
  await expect(box).toBeVisible();
  await expect(box.locator("img")).toHaveAttribute("src", /avatar-contra\.png/);
  await expect(box.locator("figcaption")).toContainText("Contra");
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  await expect(zoom).toBeFocused();

  // From the feed an avatar still opens the profile; the card it shows has a picture that enlarges.
  await open(page, "#/home");
  await page.locator("#feed .avatar[data-avatar-key]").first().hover();
  const card = page.locator(".profile-hovercard .avatar-zoom");
  await expect(card).toBeVisible();
  await card.click();
  await expect(page.locator("dialog.lightbox[open] img")).toHaveAttribute("src", /avatar-/);
});

test("profile tabs: notes, replies, reposts, media and articles each show their own content", async ({ page }) => {
  const f = await richClient(page, { port: "", authorReplies: true });
  await open(page, "#/profile/" + f.pub.contra);
  const tabs = page.locator(".profile-tabs");
  await expect(tabs.locator("[role=tab]")).toHaveText(["Note", "Risposte", "Repost", "Media", "Articoli"]);
  const feed = page.locator("#feed");

  await expect(tabs.locator('[aria-selected="true"]')).toHaveText("Note");
  await expect(feed).toContainText("Infrastructure, not apps.");
  await expect(feed).not.toContainText("Taglia L, arancione");

  await tabs.getByRole("tab", { name: "Risposte" }).click();
  await expect(feed).toContainText("Taglia L, arancione");
  await expect(feed).not.toContainText("Infrastructure, not apps.");

  await tabs.getByRole("tab", { name: "Repost" }).click();
  await expect(feed).toContainText("Una riflessione lunga"); // Sofia's note, reposted by Contra
  await expect(feed.locator(".repost-context").first()).toContainText("Contra ha fatto repost");
  await expect(feed).not.toContainText("Taglia L, arancione");

  await tabs.getByRole("tab", { name: "Media" }).click();
  await expect(feed).toContainText("Nessun media trovato.");

  await tabs.getByRole("tab", { name: "Articoli" }).click();
  await expect(feed).toBeHidden();
  const articles = page.locator("#profile-articles");
  await expect(articles).toContainText("Relay: piccole cose, grandi conseguenze");
  await articles.getByRole("button", { name: /Leggi/ }).click();
  await expect(page.locator("#content")).toContainText("Relay: piccole cose, grandi conseguenze");

  // Keyboard: arrows move between tabs.
  await open(page, "#/profile/" + f.pub.pixelmonk);
  await expect(page.locator(".profile-tabs")).toBeVisible();
  const media = page.locator(".profile-tabs").getByRole("tab", { name: "Media" });
  await page.locator(".profile-tabs").getByRole("tab", { name: "Note" }).focus();
  await page.keyboard.press("End"); // Articoli
  await page.keyboard.press("ArrowLeft"); // Media
  await expect(media).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#feed .note")).toHaveCount(2); // the photo and the gallery
  await expect(page.locator("#feed")).toContainText("Luce di fine novembre");
});

test("Saved brings in what other apps saved: standard list, bookmark sets, the old list, and private entries on request", async ({ page }) => {
  const f = await richClient(page, {
    port: "",
    extra: (fx) => {
      const mine = fx.keys.nadia;
      const sign = (kind, tags, content = "", at = NOW - 500) => finalizeEvent({ kind, created_at: at, tags, content }, mine);
      const secret = nip44.encrypt(JSON.stringify([["e", fx.notes.photo.id]]), nip44.getConversationKey(mine, fx.pub.nadia));
      return [
        sign(10003, [["e", fx.notes.contra.id]]), // standard list
        sign(30003, [["d", "read-later"], ["e", fx.notes.source.id], ["a", `30023:${fx.pub.sofia}:stare-in-rete`]]), // a named set
        sign(30001, [["d", "bookmark"], ["e", fx.notes.audio.id]]), // the old generic list
        sign(30003, [["d", "private-set"]], secret), // encrypted to herself
      ];
    },
  });
  await open(page, "#/bookmarks");
  const status = page.locator("#saved-import-status");
  await expect(status).toContainText("Importati 4 salvati dalle altre app.");
  const feed = page.locator("#feed");
  await expect(feed).toContainText("Infrastructure, not apps."); // standard list
  await expect(feed).toContainText("I wonder when The Scruples Standard"); // set
  await expect(feed).toContainText("Sigla nuova"); // old list
  await expect(page.locator("#saved-content")).toContainText("Un altro modo di stare in rete"); // article in the set
  await expect(feed).not.toContainText("Luce di fine novembre"); // private: not read unless asked
  expect(await published(page, 10003)).toHaveLength(0); // importing never publishes anything

  await page.getByRole("button", { name: "Importa dalle altre app" }).click();
  await expect(status).toContainText("Importati 1 salvati dalle altre app.");
  await expect(feed).toContainText("Luce di fine novembre");
  // The private entry is not written to this browser's storage in the clear.
  const stored = await page.evaluate((pub) => localStorage.getItem("outkast-bookmarks:" + pub), f.pub.nadia);
  expect(stored).not.toContain(f.notes.photo.id);
  expect(stored).toContain(f.notes.contra.id);

  // Removing one here is respected: importing again does not bring it back.
  await feed.locator(`[data-note-id="${f.notes.contra.id}"] [data-bookmark]`).click();
  await expect(feed).not.toContainText("Infrastructure, not apps.");
  await page.getByRole("button", { name: "Importa dalle altre app" }).click();
  await expect(status).toContainText("Nessun nuovo salvato dalle altre app.");
  await expect(feed).not.toContainText("Infrastructure, not apps.");
});

const lightning = (fx) => [
  finalizeEvent(
    { kind: 0, created_at: NOW - 1800, tags: [], content: JSON.stringify({ display_name: "ABH3PO", name: "abh3po", lud16: "abh3po@pay.example" }) },
    fx.keys.abh3po,
  ),
];
const lightningService = async (route, url, fx) => {
  if (url.hostname !== "pay.example") return false;
  const headers = { "Access-Control-Allow-Origin": "*" };
  if (url.pathname.startsWith("/.well-known/lnurlp/")) {
    await route.fulfill({
      contentType: "application/json",
      headers,
      body: JSON.stringify({ tag: "payRequest", callback: "https://pay.example/cb", minSendable: 1000, maxSendable: 100000000, allowsNostr: true, nostrPubkey: fx.pub.abh3po, metadata: "[]" }),
    });
    return true;
  }
  const descriptionHash = createHash("sha256").update(url.searchParams.get("nostr")).digest("hex");
  await route.fulfill({ contentType: "application/json", headers, body: JSON.stringify({ pr: invoiceFixture({ amount: 21000, descriptionHash }) }) });
  return true;
};

test("a prepared Lightning invoice comes with a QR code a wallet can scan", async ({ page }) => {
  await richClient(page, { port: "", extra: lightning, routes: lightningService });
  await page.locator("#feed [data-zap]").first().click();
  const dialog = page.locator("dialog.zap-dialog");
  await dialog.getByRole("button", { name: "Prepara fattura" }).click();
  const qr = dialog.locator("#zap-qr svg");
  await expect(qr).toBeVisible();
  await expect(dialog.locator("#zap-qr")).toContainText("Inquadra il codice con un wallet Lightning.");
  await expect(dialog.locator("#zap-qr a")).toHaveAttribute("href", /^lightning:lnbc/);
  const invoice = await dialog.locator("textarea").inputValue();
  expect(invoice).toMatch(/^lnbc/);

  // Decode it the way a phone would: from pixels.
  const decoder = spawnSync("zbarimg", ["--version"]);
  test.skip(decoder.status !== 0, "zbarimg is not installed");
  const file = join(mkdtempSync(join(tmpdir(), "outkast-qr-")), "invoice.png");
  writeFileSync(file, await qr.screenshot());
  const read = spawnSync("zbarimg", ["--quiet", "--raw", "-Sqrcode.enable", file], { encoding: "utf8" });
  expect(read.stdout.trim()).toBe("LIGHTNING:" + invoice.toUpperCase());
});

test("paying without a linked wallet is a red error with a red way to fix it", async ({ page }) => {
  await richClient(page, { port: "", extra: lightning, routes: lightningService });
  await page.locator("#feed [data-zap]").first().click();
  const dialog = page.locator("dialog.zap-dialog");
  await dialog.getByRole("button", { name: "Prepara fattura" }).click();
  const status = dialog.locator("#zap-status");
  await expect(status).not.toHaveClass(/is-error/); // progress is not an error
  await dialog.locator("#zap-pay").click();
  await expect(status).toHaveClass(/is-error/);
  await expect(status).toHaveAttribute("role", "alert");
  await expect(status).toContainText("Collega prima NWC.");
  expect(await status.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(255, 138, 128)"); // --danger
  const fix = status.getByRole("button", { name: "Collega un wallet NWC" });
  expect(await fix.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(255, 138, 128)");
  await fix.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator("#nwc-connect")).toBeVisible();
});

test("custom emoji: add one to your list, then react with it", async ({ page }) => {
  const f = await richClient(page, { port: "" });
  const note = page.locator("#feed .note").first();
  const id = await note.getAttribute("data-note-id");
  await note.locator(".note-actions [data-react]").click();
  const picker = page.locator(".reaction-picker");
  await expect(picker).toBeVisible();
  await expect(picker.locator(".reaction-quick button")).toHaveCount(8);

  await picker.getByText("Aggiungi un’emoji personalizzata").click();
  await picker.locator('input[name="shortcode"]').fill("pepe");
  await picker.locator('input[name="url"]').fill("not a url");
  await picker.getByRole("button", { name: "Aggiungi" }).click();
  await expect(picker.locator(".reaction-status")).toContainText("https"); // refused, nothing published
  expect(await published(page, 10030)).toHaveLength(0);
  await picker.locator('input[name="url"]').fill("https://media.example/square-a.png");
  await picker.getByRole("button", { name: "Aggiungi" }).click();
  await expect(picker.locator('[data-react-custom="pepe"]')).toBeVisible();
  const [list] = await published(page, 10030);
  expect(list.pubkey).toBe(f.pub.nadia);
  expect(list.tags).toContainEqual(["emoji", "pepe", "https://media.example/square-a.png"]);

  await picker.locator('[data-react-custom="pepe"]').click();
  await expect(picker).toHaveCount(0);
  await expect.poll(async () => (await published(page, 7)).length).toBe(1);
  const [reaction] = await published(page, 7);
  expect(reaction.content).toBe(":pepe:");
  expect(reaction.tags).toContainEqual(["e", id]);
  expect(reaction.tags).toContainEqual(["emoji", "pepe", "https://media.example/square-a.png"]);

  // A plain emoji from the quick row is an ordinary NIP-25 reaction.
  await note.locator(".note-actions [data-react]").click();
  await page.locator('.reaction-quick [data-react-unicode="🔥"]').click();
  await expect.poll(async () => (await published(page, 7)).length).toBe(2);
  expect((await published(page, 7)).map((e) => e.content).sort()).toEqual([":pepe:", "🔥"].sort());
});

// Six 44 px targets do not fit the action bar of a 320 px phone: there the emoji reaction lives in the note menu.
test("custom emoji: on the narrowest phones the reaction is in the note menu, with nothing overflowing", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await richClient(page, { port: "" });
  const note = page.locator("#feed .note").first();
  await expect(note.locator(".note-actions [data-react]")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await note.locator(".note-more > summary").click();
  await note.locator(".note-menu [data-react]").click();
  const picker = page.locator(".reaction-picker");
  await expect(picker).toBeVisible();
  // On a phone the picker is a bottom sheet inside the viewport. It is anchored to the "⋯" button, which stays on
  // screen, not to the menu item that has just closed: closing it must give the focus back to something visible.
  const sheet = await picker.boundingBox();
  expect(sheet.x).toBeGreaterThanOrEqual(0);
  expect(sheet.x + sheet.width).toBeLessThanOrEqual(320);
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(note.locator(".note-more > summary")).toBeFocused();
  await note.locator(".note-more > summary").click();
  await note.locator(".note-menu [data-react]").click();
  await expect(picker).toBeVisible();
  await picker.locator('.reaction-quick [data-react-unicode="🔥"]').click();
  await expect.poll(async () => (await published(page, 7)).map((e) => e.content)).toContain("🔥");
});
