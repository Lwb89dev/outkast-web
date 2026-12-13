// The note composer: tools (photo/video, GIF, poll, emoji, schedule), paste-to-upload, per-place drafts.
import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { richClient } from "./visual/rich-client.js";
import { goTo } from "./helpers/client.js";

test.use({ viewport: { width: 1440, height: 900 } });

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function open(page, options = {}) {
  const fixture = await richClient(page, { port: "", clock: false, ...options });
  await page.locator("#note").click();
  return fixture;
}
// The relay mock records one frame per connected relay, so the same event shows up once per relay.
const published = async (page) => {
  const all = await page.evaluate(() => window.__visualPublished);
  return [...new Map(all.map((e) => [e.id, e])).values()];
};

test("the composer offers photo/video, GIF, poll, emoji and schedule", async ({ page }) => {
  await open(page);
  for (const tool of ["media", "gif", "poll", "emoji", "schedule"])
    await expect(page.locator(`#composer-tools [data-tool="${tool}"]`)).toBeVisible();
});

test("an emoji is inserted where the cursor is, and remembered", async ({ page }) => {
  await open(page);
  await page.locator("#note").fill("ciao  mondo");
  await page.locator("#note").evaluate((el) => el.setSelectionRange(5, 5));
  await page.locator('#composer-tools [data-tool="emoji"]').click();
  await page.locator("#composer-popover .emoji-search").fill("fuoco");
  await page.locator('[data-emoji="🔥"]').click();
  await expect(page.locator("#note")).toHaveValue("ciao 🔥 mondo");
  expect(await page.evaluate(() => localStorage.getItem("outkast-recent-emoji"))).toContain("🔥");
  await page.keyboard.press("Escape");
  await expect(page.locator("#composer-popover")).toBeHidden();
});

test("GIF search falls back from nostr.build to GIFverse and posts the link, not an upload", async ({ page }) => {
  const asked = [];
  await open(page);
  await page.route(/^https:\/\/(gifs\.nostr\.build|gifverse\.net)\//, (route) => {
    const url = new URL(route.request().url());
    asked.push(url.hostname + url.pathname);
    if (url.hostname === "gifs.nostr.build")
      return route.fulfill({ status: 403, headers: CORS, contentType: "application/json", body: '{"error":"client_not_registered"}' });
    if (url.pathname.startsWith("/media/"))
      return route.fulfill({ headers: CORS, contentType: "image/gif", body: Buffer.from("R0lGODlhAQABAAAAACw=", "base64") });
    return route.fulfill({
      headers: CORS,
      contentType: "application/json",
      body: JSON.stringify({ results: [{ i: "cat123", ti: "Gatto", w: 200, h: 120, nsfw: false }], pagination: { offset: 0, has_more: false } }),
    });
  });
  await page.locator('#composer-tools [data-tool="gif"]').click();
  await expect(page.locator(".gif-item")).toHaveCount(1);
  await expect(page.locator("#gif-credit")).toContainText("GIFverse");
  expect(asked.some((a) => a.startsWith("gifs.nostr.build"))).toBe(true);
  await page.locator(".gif-item").click();
  await expect(page.locator("#note")).toHaveValue("https://gifverse.net/media/cat123/original.gif\n");
  await expect(page.locator("#composer-popover")).toBeHidden();
});

test("a poll is published as a poll, with the note text as the question", async ({ page }) => {
  await open(page);
  await page.locator("#note").fill("Pizza o pasta?");
  await page.locator('#composer-tools [data-tool="poll"]').click();
  const options = page.locator("[data-poll-option]");
  await expect(options).toHaveCount(2);
  await options.nth(0).fill("Pizza");
  await options.nth(1).fill("Pasta");
  await page.locator("[data-poll-add]").click();
  await page.locator("[data-poll-option]").nth(2).fill("Entrambe");
  await page.locator("#publish").click();
  await expect(page.locator("#toast")).toContainText(/Sondaggio pubblicato/);
  const [event] = (await published(page)).filter((e) => e.kind === 1068);
  expect(event.content).toBe("Pizza o pasta?");
  expect(event.tags.filter((t) => t[0] === "option").map((t) => t[2])).toEqual(["Pizza", "Pasta", "Entrambe"]);
  expect(event.tags.some((t) => t[0] === "endsAt")).toBe(true);
});

test("a scheduled note waits on this device and goes out when its time comes", async ({ page }) => {
  const fixture = await open(page);
  await page.locator("#note").fill("Buongiorno dal futuro");
  await page.locator('#composer-tools [data-tool="schedule"]').click();
  await page.locator('[data-in="60"]').click();
  await page.locator("#schedule-set").click();
  await expect(page.locator("#publish")).toHaveText("Programma");
  await expect(page.locator("#schedule-chip")).toContainText("Programmata per");
  await page.locator("#publish").click();
  await expect(page.locator("#toast")).toContainText(/Nota programmata per/);
  expect((await published(page)).filter((e) => e.content === "Buongiorno dal futuro")).toHaveLength(0);
  const key = "outkast-scheduled:" + fixture.pub.nadia;
  const queue = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
  expect(queue).toHaveLength(1);
  expect(queue[0].template).not.toHaveProperty("sig");
  await expect(page.locator("#note")).toHaveValue("");

  // Its time arrives while the app is open: it is signed and sent.
  await page.evaluate((k) => {
    const list = JSON.parse(localStorage.getItem(k));
    list[0].due = Date.now() - 1000;
    localStorage.setItem(k, JSON.stringify(list));
    window.dispatchEvent(new Event("online"));
  }, key);
  await expect.poll(async () => (await published(page)).filter((e) => e.content === "Buongiorno dal futuro").length).toBe(1);
  expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull();
});

test("a note that came due long ago is not sent blindly: it waits for a person", async ({ page }) => {
  const fixture = await open(page);
  const key = "outkast-scheduled:" + fixture.pub.nadia;
  await page.evaluate(
    ({ k, owner }) => {
      localStorage.setItem(
        k,
        JSON.stringify([{ id: "vecchia0001", due: Date.now() - 3 * 3600 * 1000, template: { kind: 1, tags: [], content: "Nota rimasta indietro" } }]),
      );
      window.dispatchEvent(new Event("online"));
    },
    { k: key, owner: fixture.pub.nadia },
  );
  await expect(page.locator("#toast")).toContainText(/scaduta mentre OUTKAST era chiuso/);
  expect((await published(page)).filter((e) => e.content === "Nota rimasta indietro")).toHaveLength(0);
  await page.locator('#composer-tools [data-tool="schedule"]').click();
  await expect(page.locator(".schedule-when.is-late")).toContainText("scaduta");
  await page.locator("[data-now]").click();
  await expect.poll(async () => (await published(page)).filter((e) => e.content === "Nota rimasta indietro").length).toBe(1);
});

test("Ctrl+V of a picture uploads it to the profile's Blossom server and it can be published at once", async ({ page }) => {
  await open(page);
  let uploaded;
  await page.route(/^https:\/\/blossom\.band\//, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    // The attachment chip shows the uploaded picture: a plain GET of the file, not the upload.
    if (request.method() === "GET") return route.fulfill({ headers: CORS, contentType: "image/png", body: PNG });
    // Chromium does not expose a Blob body to route handlers, but the file is the PNG the test pasted.
    const body = PNG;
    const sha256 = createHash("sha256").update(body).digest("hex");
    uploaded = { auth: (await request.allHeaders()).authorization, sha256 };
    return route.fulfill({
      status: 200,
      headers: CORS,
      contentType: "application/json",
      body: JSON.stringify({ url: `https://blossom.band/${sha256}.png`, sha256, size: body.length, type: "image/png" }),
    });
  });
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], "image.png", { type: "image/png" }));
    document.querySelector("#note").dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, PNG.toString("base64"));
  await expect(page.locator(".attachment-chip")).toHaveCount(1);
  await expect(page.locator("#note")).toHaveValue(/^https:\/\/blossom\.band\/[a-f0-9]{64}\.png$/);
  expect(uploaded.auth).toMatch(/^Nostr /);
  await page.locator("#publish").click();
  await expect(page.locator("#toast")).toContainText(/Nota pubblicata/);
  const [event] = (await published(page)).filter((e) => e.content.includes("blossom.band"));
  expect(event.tags.find((t) => t[0] === "imeta")?.[1]).toContain("https://blossom.band/");
});

test("pasting text is left alone", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData("text/plain", "solo testo");
    const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    document.querySelector("#note").dispatchEvent(event);
    window.__pasteHandled = event.defaultPrevented;
  });
  expect(await page.evaluate(() => window.__pasteHandled)).toBe(false);
});

test("every profile starts with a Blossom server already set in its settings", async ({ page }) => {
  await richClient(page, { port: "", clock: false });
  await goTo(page, "settings");
  await page.locator('[data-settings-tab="media"]').click();
  const servers = page.locator("#pref-mediaServers");
  await expect(servers).toHaveValue(/https:\/\/blossom\.band\//);
  // Emptying the list never leaves a profile without a server: the defaults come back.
  await servers.fill("");
  await page.locator("#save-media").click();
  await expect(servers).toHaveValue(/https:\/\/blossom\.band\//);
  await expect(page.locator("#media-status")).toContainText(/predefiniti/);
});

test("\"Scrivi una nota\" inside a conversation starts a standalone note, not a comment", async ({ page }) => {
  await open(page);
  await page.locator(".note[data-note-id] p").first().click();
  await expect(page.locator("#thread-composer")).toBeVisible();
  await page.locator("#thread-composer #note").fill("questa è una risposta a metà");

  await page.locator(".write-note[data-compose]").click();
  await expect(page.locator("#thread-composer")).toHaveCount(0);
  await expect(page.locator("#note")).toBeFocused();
  await expect(page.locator("#note")).toHaveValue("", { timeout: 3000 });

  await page.locator("#note").fill("una nota tutta mia");
  await page.locator("#publish").click();
  await expect(page.locator("#toast")).toContainText(/Nota pubblicata/);
  const [event] = (await published(page)).filter((e) => e.content === "una nota tutta mia");
  expect(event.kind).toBe(1);
  expect(event.tags.filter((t) => t[0] === "e")).toHaveLength(0);

  // The reply typed in the conversation is still there when going back to it.
  await page.locator(".note[data-note-id] p").first().click();
  await expect(page.locator("#thread-composer #note")).toHaveValue("questa è una risposta a metà");
});
