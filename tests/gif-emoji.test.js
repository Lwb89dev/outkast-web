import { test } from "node:test";
import assert from "node:assert/strict";
import { createGifSearch, parseNostrBuild, parseGifverse, normalizeGifQuery } from "../src/services/gif-search.js";
import { EMOJI_GROUPS, recentEmoji, rememberEmoji } from "../src/ui/emoji-data.js";

const reply = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
const nb = { items: [{ id: "n1", url: "https://i.nostr.build/a.gif", width: 200, height: 100, format: "gif", title: "gm", previews: { w240: { animated: "https://i.nostr.build/a-240.webp" } } }] };
const gv = { results: [{ i: "abc123", ti: "Cat", w: 300, h: 200, nsfw: false }, { i: "bad1", nsfw: true }, { i: "../x" }] };

test("nostr.build results become safe https GIF entries", () => {
  const [gif] = parseNostrBuild(nb);
  assert.equal(gif.url, "https://i.nostr.build/a.gif");
  assert.equal(gif.thumb, "https://i.nostr.build/a-240.webp");
  assert.equal(gif.type, "image/gif");
  const hostile = parseNostrBuild({ items: [{ id: "x", url: "http://evil.example/a.gif", width: 1, height: 1, format: "gif", previews: { w240: { still: "https://i.nostr.build/s.webp" } } }, { id: "y", url: "javascript:alert(1)", width: 1, height: 1, format: "gif", previews: {} }, { id: "z", url: "https://192.168.1.2/a.gif", width: 1, height: 1, format: "gif", previews: { w240: { still: "https://i.nostr.build/s.webp" } } }] });
  assert.deepEqual(hostile, []);
});

test("GIFverse results drop NSFW and malformed ids and point at the original file", () => {
  const list = parseGifverse(gv);
  assert.equal(list.length, 1);
  assert.equal(list[0].url, "https://gifverse.net/media/abc123/original.gif");
});

test("search asks nostr.build first and falls back to GIFverse when this origin is not registered", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return String(url).startsWith("https://gifs.nostr.build") ? reply(403, { error: "client_not_registered" }) : reply(200, gv);
  };
  const search = createGifSearch({ fetchImpl });
  const first = await search.search("Gatto  Pazzo");
  assert.equal(first.source, "gifverse");
  assert.match(calls[0], /gifs\.nostr\.build\/api\/v1\/search\?q=gatto\+pazzo/);
  assert.match(calls[0], /safe=1/);
  assert.match(calls[1], /gifverse\.net\/api\/v1\/search/);
  await search.search("");
  assert.equal(calls.filter((c) => c.includes("gifs.nostr.build")).length, 1, "a refused origin is not asked again");
  assert.match(calls.at(-1), /gifverse\.net\/api\/v1\/trending/);
});

test("when nostr.build answers, GIFverse is never contacted", async () => {
  const calls = [];
  const search = createGifSearch({ fetchImpl: async (url) => (calls.push(String(url)), reply(200, nb)) });
  assert.equal((await search.search("gm")).source, "nostr.build");
  assert.equal(calls.length, 1);
});

test("requests carry no credentials or referrer", async () => {
  let init;
  const search = createGifSearch({ fetchImpl: async (url, options) => ((init = options), reply(200, nb)) });
  await search.search("gm");
  assert.equal(init.credentials, "omit");
  assert.equal(init.referrerPolicy, "no-referrer");
  assert.equal(normalizeGifQuery("  A  B "), "a b");
});

test("recent emoji are remembered newest first, bounded and limited to the catalogue", () => {
  const map = new Map();
  const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
  assert.deepEqual(recentEmoji(storage), []);
  rememberEmoji("😀", storage);
  rememberEmoji("🔥", storage);
  rememberEmoji("😀", storage);
  assert.deepEqual(recentEmoji(storage), ["😀", "🔥"]);
  rememberEmoji("<script>", storage);
  assert.deepEqual(recentEmoji(storage), ["😀", "🔥"]);
  assert.ok(EMOJI_GROUPS.every((g) => g.items.length > 10));
});
