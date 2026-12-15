import { test } from "node:test";
import assert from "node:assert/strict";
import { mediaUrls } from "../src/lib/media-urls.js";
import { hasMedia } from "../src/lib/profile-tabs.js";

test("media detection preserves link order, case, queries and image-only filtering", () => {
  const text = "Foto https://cdn.example/photo.JPG?w=800 poi https://cdn.example/clip.mp4#t=1 e https://cdn.example/song.mp3";
  assert.deepEqual([...mediaUrls(text)], ["https://cdn.example/photo.JPG?w=800", "https://cdn.example/clip.mp4#t=1", "https://cdn.example/song.mp3"]);
  assert.deepEqual([...mediaUrls(text, { imagesOnly: true })], ["https://cdn.example/photo.JPG?w=800"]);
  assert.deepEqual([...mediaUrls("https://cdn.example/article")], []);
});

test("long strings of URL prefixes cannot restart the media scan at each prefix", () => {
  const text = "https://x/".repeat(12000);
  assert.deepEqual([...mediaUrls(text)], []);
  assert.equal(hasMedia({ kind: 1, tags: [], content: text }), false);
  assert.deepEqual([...mediaUrls(text + " https://cdn.example/last.png", { imagesOnly: true })], ["https://cdn.example/last.png"]);
});
