import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { JSDOM } from "jsdom";
import { EMOJI_GROUPS, EMOJI_COUNT, EMOJI_VERSION, filterEmoji, recentEmoji, rememberEmoji } from "../src/ui/emoji-data.js";
import { OUTKAST_EMOJI, outkastPack } from "../src/ui/outkast-emoji.js";
import { createCustomEmoji } from "../src/services/custom-emoji-library.js";
import { buildNote, readDraft, draftStorageKey, emptyDraft } from "../src/services/drafts.js";
import { renderText } from "../src/lib/content.js";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools";

const memory = () => { const data = new Map(); return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }; };

test("the picker covers every fully-qualified sequence in the official Unicode keyboard data", () => {
  const expected = readFileSync("notices/unicode/emoji-test.txt", "utf8").split("\n")
    .filter((line) => /; fully-qualified\s+#/.test(line))
    .map((line) => String.fromCodePoint(...line.split(";")[0].trim().split(/\s+/).map((hex) => parseInt(hex, 16))));
  const actual = EMOJI_GROUPS.flatMap((g) => g.items);
  assert.equal(EMOJI_VERSION, "18.0"); assert.equal(EMOJI_COUNT, 3963);
  assert.deepEqual(new Set(actual), new Set(expected));
  assert.equal(actual.length, new Set(actual).size);
  for (const emoji of ["🙂‍↔️", "🫩", "🫫", "🧑🏽‍🚀", "🇮🇹", "🏴‍☠️"]) assert.ok(actual.includes(emoji), emoji);
});

test("search and tone filtering preserve complete ZWJ and modifier sequences", () => {
  const all = EMOJI_GROUPS.flatMap((g) => g.items);
  assert.deepEqual(filterEmoji(all, "thumbs up", "1"), ["👍🏻"]);
  assert.deepEqual(filterEmoji(all, "thumbs up", "5"), ["👍🏿"]);
  assert.deepEqual(filterEmoji(all, "thumbs up", "base"), ["👍"]);
  assert.ok(filterEmoji(all, "cuore").includes("❤️"));
  assert.ok(filterEmoji(all, "astronaut", "3").includes("🧑🏽‍🚀"));
  const storage = memory(); rememberEmoji("🙂‍↔️", storage); assert.deepEqual(recentEmoji(storage), ["🙂‍↔️"]);
});

test("all 132 expressions have unique legal shortcodes, valid SVG sources and transparent 256px PNGs", () => {
  assert.equal(OUTKAST_EMOJI.length, 132);
  assert.equal(new Set(OUTKAST_EMOJI.map((e) => e.shortcode)).size, 132);
  assert.equal(new Set(OUTKAST_EMOJI.map((e) => e.emoji)).size, 132);
  for (const emoji of OUTKAST_EMOJI) {
    assert.match(emoji.shortcode, /^[a-z0-9_]{1,64}$/);
    assert.ok(existsSync("public" + emoji.previewUrl));
    const png = readFileSync("public" + emoji.previewUrl);
    assert.equal(png.readUInt32BE(16), 256); assert.equal(png.readUInt32BE(20), 256);
    assert.equal(png[25], 6, "RGBA PNG");
    const svg = readFileSync(`public/emoji/outkast/${emoji.code}.svg`, "utf8");
    const doc = new JSDOM(svg, { contentType: "image/svg+xml" });
    assert.equal(doc.window.document.querySelectorAll("script,foreignObject,image").length, 0);
    doc.window.close();
  }
  const pack = JSON.parse(readFileSync("public/emoji/outkast/pack.json", "utf8"));
  assert.equal(pack.kind, 30030); assert.equal(pack.tags.filter((t) => t[0] === "emoji").length, 132);
});

test("installing the NIP-30 set publishes one pack and links it without overwriting the person's emoji list", async () => {
  const secret = generateSecretKey(), owner = getPublicKey(secret), published = [];
  const original = finalizeEvent({ kind: 10030, created_at: 100, content: "keep", tags: [["emoji", "mine", "https://example.org/mine.png"], ["alt", "My list"]] }, secret);
  const library = createCustomEmoji({ getIdentity: () => owner, getRelays: () => ["wss://relay.example"], storage: memory(),
    pool: { querySync: async (urls, filter) => filter.kinds.includes(10030) ? [original] : [] },
    publish: async (event) => published.push(event) });
  assert.equal(published.length, 0);
  await library.installPack(outkastPack());
  assert.deepEqual(published.map((e) => e.kind), [30030, 10030]);
  assert.equal(published[0].tags.filter((t) => t[0] === "emoji").length, 132);
  assert.ok(published[1].tags.some((t) => t[0] === "a" && t[1] === `30030:${owner}:outkast-faces`));
  assert.deepEqual(published[1].tags.slice(0, 2), original.tags);
  assert.equal(published[1].content, "keep");
  assert.equal(library.cached().length, 133);
});

test("mascot emoji survive draft reloads and become NIP-30 tags only when present in the note", () => {
  const storage = memory(), emoji = OUTKAST_EMOJI[0];
  const draft = { ...emptyDraft(), text: `Ciao :${emoji.shortcode}:`, emojis: [emoji, OUTKAST_EMOJI[1]] };
  storage.setItem(draftStorageKey("owner"), JSON.stringify(draft));
  const event = buildNote(readDraft(storage, "owner"), "owner");
  assert.deepEqual(event.tags.filter((t) => t[0] === "emoji"), [["emoji", emoji.shortcode, emoji.url]]);
  const markup = renderText(event.content, { event });
  assert.ok(markup.includes(`src="${emoji.previewUrl}"`));
  assert.doesNotMatch(renderText(event.content), /<img/);
  assert.doesNotMatch(renderText(event.content, { event: { ...event, tags: [["emoji", emoji.shortcode, "javascript:alert(1)"]] } }), /<img/);
});

test("switching accounts during pack publication cannot write the new account's local emoji cache", async () => {
  const original = getPublicKey(generateSecretKey()), storage = memory();
  let identity = original;
  const library = createCustomEmoji({ getIdentity: () => identity, getRelays: () => ["wss://relay.example"], storage,
    pool: { querySync: async () => [] }, publish: async (event) => { if (event.kind === 10030) identity = "new-owner"; } });
  await assert.rejects(library.installPack(outkastPack()), /Sessione cambiata/);
  assert.equal(storage.getItem("outkast-custom-emoji:new-owner"), null);
});
