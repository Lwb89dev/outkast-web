import { test } from "node:test";
import assert from "node:assert/strict";
import { articleSummary, belongsToProfileTab, hasMedia, isReply, latestArticles, repostTarget } from "../src/lib/profile-tabs.js";

const hex = (n) => n.toString(16).padStart(64, "0");
const KEY = hex(100);
const note = (over = {}) => ({ id: hex(1), pubkey: KEY, kind: 1, created_at: 10, content: "ciao", tags: [], ...over });

test("a reply is a note that points at another note; a quote or a mention is not", () => {
  assert.equal(isReply(note()), false);
  assert.equal(isReply(note({ tags: [["e", hex(2), "", "reply"]] })), true);
  assert.equal(isReply(note({ tags: [["e", hex(2)]] })), true);
  assert.equal(isReply(note({ tags: [["q", hex(2)], ["p", hex(3)]] })), false);
  assert.equal(isReply(note({ kind: 6, tags: [["e", hex(2)]] })), false);
});

test("media is an attachment or a direct link to an image, video or audio file", () => {
  assert.equal(hasMedia(note({ content: "guarda https://example.org/a/foto.JPG?w=800" })), true);
  assert.equal(hasMedia(note({ content: "https://example.org/clip.mp4" })), true);
  assert.equal(hasMedia(note({ content: "https://example.org/articolo" })), false);
  assert.equal(hasMedia(note({ tags: [["imeta", "url https://cdn.example/x", "m image/webp"]] })), true);
  assert.equal(hasMedia(note({ tags: [["imeta", "url https://cdn.example/x", "m application/pdf"]] })), false);
  assert.equal(hasMedia(note({ tags: [["imeta", "url https://cdn.example/no-mime"]] })), true);
  assert.equal(hasMedia(note({ kind: 30023, content: "https://example.org/a.png" })), false);
});

test("each note lands in exactly the tabs it belongs to", () => {
  const plain = note();
  const reply = note({ id: hex(2), tags: [["e", hex(9), "", "reply"]] });
  const photo = note({ id: hex(3), content: "https://example.org/p.png" });
  const stranger = note({ id: hex(4), pubkey: hex(200) });
  const reposts = new Map([[stranger.id, 50]]);
  const where = (n) => ["notes", "replies", "reposts", "media"].filter((tab) => belongsToProfileTab(n, tab, { key: KEY, reposts }));
  assert.deepEqual(where(plain), ["notes"]);
  assert.deepEqual(where(reply), ["replies"]);
  assert.deepEqual(where(photo), ["notes", "media"]);
  assert.deepEqual(where(stranger), ["reposts"], "a reposted note belongs to its author, but shows under Repost");
});

test("a repost names its target and keeps the embedded copy only when it matches", () => {
  const original = note({ id: hex(7), pubkey: hex(8) });
  const withCopy = { kind: 6, tags: [["e", hex(7)], ["p", hex(8)]], content: JSON.stringify(original) };
  assert.deepEqual(repostTarget(withCopy), { id: hex(7), embedded: original });
  assert.equal(repostTarget({ kind: 6, tags: [["e", hex(7)]], content: JSON.stringify(note({ id: hex(99) })) }).embedded, null);
  assert.deepEqual(repostTarget({ kind: 16, tags: [["e", hex(7)]], content: "" }), { id: hex(7), embedded: null });
  assert.equal(repostTarget({ kind: 6, tags: [["p", hex(8)]], content: "" }), null);
  assert.equal(repostTarget(note()), null);
});

test("articles: newest version of each, newest article first, with a usable summary", () => {
  const a1 = note({ id: hex(11), kind: 30023, created_at: 100, tags: [["d", "uno"], ["title", "Primo"]] });
  const a2 = note({ id: hex(12), kind: 30023, created_at: 200, tags: [["d", "uno"], ["title", "Primo, rivisto"], ["summary", "Sintesi"], ["image", "https://x/y.png"], ["published_at", "50"]] });
  const b = note({ id: hex(13), kind: 30023, created_at: 150, tags: [["d", "due"]] });
  assert.deepEqual(latestArticles([a1, a2, b, note()]).map((e) => e.id), [hex(12), hex(13)]);
  assert.deepEqual(articleSummary(a2), { identifier: "uno", title: "Primo, rivisto", summary: "Sintesi", image: "https://x/y.png", publishedAt: 50 });
  assert.equal(articleSummary(b).title, "Articolo");
});
