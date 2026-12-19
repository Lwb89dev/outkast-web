import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSecretKey, getPublicKey, nip19 } from "nostr-tools";
import { cleanName, profileName } from "../src/services/profiles.js";
import { plainPreview } from "../src/lib/plain-preview.js";
import { hashtagsOf } from "../src/ui/orbit.js";
import { relativeTime, timeMarkup } from "../src/ui/time.js";

test("names are stripped of bidi controls and invisible fillers, emoji sequences survive", () => {
  assert.equal(cleanName("Nadia‮ Vega"), "Nadia Vega");
  assert.equal(cleanName("A​d‌m⁠in"), "Admin");
  assert.equal(cleanName("ㅤ⠀ ​"), "");
  assert.equal(cleanName("  due   spazi  "), "due spazi");
  assert.equal(cleanName("👨‍👩‍👧 famiglia"), "👨‍👩‍👧 famiglia");
  assert.equal(cleanName("x".repeat(300)).length, 100);
  assert.equal(profileName("k", { display_name: "​ㅤ", name: "marco" }), "marco");
  assert.equal(profileName("k", { display_name: "‮", name: "" }), "Utente Nostr");
  assert.equal(profileName("k", {}), "Utente Nostr");
});

test("previews never contain public keys: people become @name, notes a marker, links a host", () => {
  const key = getPublicKey(generateSecretKey());
  const npub = nip19.npubEncode(key), nprofile = nip19.nprofileEncode({ pubkey: key, relays: [] });
  const nevent = nip19.neventEncode({ id: "a".repeat(64) });
  const name = (k) => (k === key ? "Sofia" : "?");
  const text = `ciao nostr:${npub} e ${nprofile}, guarda nostr:${nevent} https://example.com/a/b?x=1 fine`;
  const out = plainPreview(text, name);
  assert.equal(out, "ciao @Sofia e @Sofia, guarda ↳ nota citata example.com fine");
  assert.doesNotMatch(out, /npub1|nprofile1|nevent1/);
  assert.equal(plainPreview("nostr:npub1qqqqqqqqqqqqqqqqqqqqqqqq", name), "@utente");
  assert.equal(plainPreview("a".repeat(500), name).length, 280);
  assert.equal(plainPreview(undefined, name), "");
});

test("hashtags come from t tags and content, normalized and bounded", () => {
  const tags = hashtagsOf({ content: "Ciao #Nostr e #opensource! #a", tags: [["t", "Privacy"], ["t", "x".repeat(60)], ["t", "no spaces"], ["p", "z"]] });
  assert.deepEqual(tags.sort(), ["nostr", "opensource", "privacy"]);
});

test("relative times use the platform formatter and never throw on odd input", () => {
  const now = Date.UTC(2026, 11, 12, 12, 0, 0);
  const sec = now / 1000;
  assert.match(relativeTime(sec - 5, now), /\S/);
  assert.notEqual(relativeTime(sec - 3 * 3600, now), relativeTime(sec - 5 * 3600, now));
  assert.equal(timeMarkup(NaN), "");
  assert.match(timeMarkup(sec), /^<time class="note-time" data-ts="\d+" datetime="2026-12-12T12:00:00.000Z"/);
});

test("note media can be switched off in Privacy: images and audio become plain links, in notes and articles", async () => {
  const { renderText } = await import("../src/lib/content.js");
  const { renderMarkdown } = await import("../src/lib/markdown.js");
  const { JSDOM } = await import("jsdom");
  const window = new JSDOM("").window;
  const text = "guarda https://media.example/a.png e ascolta https://media.example/b.mp3";
  assert.match(renderText(text), /<img[^>]+data-avatar-src="https:\/\/media\.example\/a\.png"/);
  assert.match(renderText(text), /data-audio-player[^>]+data-src="https:\/\/media\.example\/b\.mp3"/);
  assert.match(renderMarkdown("![foto](https://media.example/a.png)", window), /<img/);
  const store = new Map([["outkast-privacy:media", "false"]]);
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  try {
    const off = renderText(text);
    assert.doesNotMatch(off, /<img|<audio|<video|data-audio-player/);
    assert.match(off, /<a href="https:\/\/media\.example\/a\.png"[^>]*rel="noopener noreferrer"/);
    const md = renderMarkdown("![foto](https://media.example/a.png)", window);
    assert.doesNotMatch(md, /<img/);
    assert.match(md, /<a href="https:\/\/media\.example\/a\.png"/);
  } finally {
    delete globalThis.localStorage;
  }
});
