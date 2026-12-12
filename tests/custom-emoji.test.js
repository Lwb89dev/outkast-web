import { test } from "node:test";
import assert from "node:assert/strict";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools";
import {
  emojiListTemplate, emojiOfReaction, isNewShortcode, packAddresses, parseEmojiTags, reactionContent, reactionTags,
} from "../src/services/custom-emoji.js";
import { createCustomEmoji } from "../src/services/custom-emoji-library.js";

const sk = generateSecretKey();
const me = getPublicKey(sk);
const author = generateSecretKey();
const authorKey = getPublicKey(author);
const hex = (n) => n.toString(16).padStart(64, "0");
const sign = (key, kind, tags, created_at = 1_700_000_000) => finalizeEvent({ kind, tags, content: "", created_at }, key);
const memory = () => {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
};

test("only emoji with a valid shortcode and a public https picture are kept, the first of each name", () => {
  const list = parseEmojiTags([
    ["emoji", "pepe", "https://cdn.example.org/pepe.png"],
    ["emoji", "pepe", "https://cdn.example.org/other.png"],
    ["emoji", "bad name", "https://cdn.example.org/x.png"],
    ["emoji", "http_only", "http://cdn.example.org/x.png"],
    ["emoji", "local", "https://192.168.1.4/x.png"],
    ["emoji", "no_url"],
    ["t", "emoji"],
  ]);
  assert.deepEqual(list, [{ shortcode: "pepe", url: "https://cdn.example.org/pepe.png" }]);
});

test("a reaction is a custom emoji only when its tag names the same shortcode", () => {
  const emoji = { shortcode: "pepe", url: "https://cdn.example.org/pepe.png" };
  const note = { id: hex(1), pubkey: hex(2), kind: 1 };
  assert.equal(reactionContent(emoji), ":pepe:");
  assert.deepEqual(reactionTags(note, emoji), [["e", hex(1)], ["p", hex(2)], ["k", "1"], ["emoji", "pepe", emoji.url]]);
  assert.deepEqual(emojiOfReaction({ kind: 7, content: ":pepe:", tags: reactionTags(note, emoji) }), emoji);
  assert.equal(emojiOfReaction({ kind: 7, content: ":frog:", tags: reactionTags(note, emoji) }), null);
  assert.equal(emojiOfReaction({ kind: 7, content: "+", tags: [] }), null);
  assert.equal(emojiOfReaction({ kind: 1, content: ":pepe:", tags: reactionTags(note, emoji) }), null);
});

test("editing the emoji list keeps pack links and tags that other apps put there", () => {
  const existing = { tags: [["emoji", "a", "https://x.example.org/a.png"], ["a", `30030:${hex(5)}:fun`], ["alt", "emoji list"]], content: "" };
  const next = emojiListTemplate(existing, { add: { shortcode: "b", url: "https://x.example.org/b.png" } });
  assert.equal(next.kind, 10030);
  assert.deepEqual(next.tags, [...existing.tags, ["emoji", "b", "https://x.example.org/b.png"]]);
  assert.deepEqual(emojiListTemplate(next, { remove: "a" }).tags.map((t) => t.join("|")), [`a|30030:${hex(5)}:fun`, "alt|emoji list", "emoji|b|https://x.example.org/b.png"]);
  const renamed = emojiListTemplate(existing, { add: { shortcode: "a", url: "https://x.example.org/new.png" } });
  assert.equal(renamed.tags.filter((t) => t[0] === "emoji" && t[1] === "a").length, 1);
  assert.deepEqual(packAddresses(existing.tags), [`30030:${hex(5)}:fun`]);
  assert.ok(isNewShortcode("pepe_2") && !isNewShortcode("pepe 2") && !isNewShortcode("") && !isNewShortcode("a".repeat(33)));
});

test("adding an emoji publishes the whole list, never just the new emoji", async () => {
  const stored = sign(sk, 10030, [["emoji", "old", "https://x.example.org/old.png"], ["a", `30030:${hex(5)}:fun`]], 1000);
  const published = [];
  const emoji = createCustomEmoji({
    pool: { querySync: async () => [stored] },
    getRelays: () => ["wss://r"],
    getIdentity: () => me,
    publish: async (template) => published.push(template),
    storage: memory(),
  });
  const all = await emoji.add({ shortcode: "new", url: "https://x.example.org/new.png" });
  assert.equal(published.length, 1);
  assert.equal(published[0].kind, 10030);
  assert.equal(published[0].pubkey, me);
  assert.ok(published[0].created_at > 1000, "newer than the list it replaces");
  assert.deepEqual(published[0].tags, [...stored.tags, ["emoji", "new", "https://x.example.org/new.png"]]);
  assert.deepEqual(all.map((e) => e.shortcode).sort(), ["new", "old"]);
  assert.deepEqual(emoji.cached().map((e) => e.shortcode).sort(), ["new", "old"]);
  await assert.rejects(emoji.add({ shortcode: "no good", url: "https://x.example.org/a.png" }), /lettere, numeri/);
  await assert.rejects(emoji.add({ shortcode: "ok", url: "http://x.example.org/a.png" }), /https/);
  assert.equal(published.length, 1);
});

test("load returns own emoji first, then those of linked packs", async () => {
  const list = sign(sk, 10030, [["emoji", "mine", "https://x.example.org/mine.png"], ["a", `30030:${authorKey}:fun`]]);
  const pack = sign(author, 30030, [["d", "fun"], ["emoji", "theirs", "https://x.example.org/theirs.png"], ["emoji", "mine", "https://x.example.org/dup.png"]]);
  const emoji = createCustomEmoji({
    pool: { querySync: async (_relays, filter) => (filter.kinds[0] === 10030 ? [list] : [pack]) },
    getRelays: () => ["wss://r"],
    getIdentity: () => me,
    publish: async () => {},
    storage: memory(),
  });
  assert.deepEqual(await emoji.load(), [
    { shortcode: "mine", url: "https://x.example.org/mine.png" },
    { shortcode: "theirs", url: "https://x.example.org/theirs.png" },
  ]);
});
