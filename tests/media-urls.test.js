import { test } from "node:test";
import assert from "node:assert/strict";
import { mediaUrls, stripUrlTrailing } from "../src/lib/media-urls.js";
import { hasMedia } from "../src/lib/profile-tabs.js";
import { renderText } from "../src/lib/content.js";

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

test("trailing punctuation, format params, Blossom hashes, mov/m4v and duplicates render as media and never as links", () => {
  assert.deepEqual(stripUrlTrailing("https://cdn.example/pic.jpg."), { raw: "https://cdn.example/pic.jpg", suffix: "." });
  assert.deepEqual(stripUrlTrailing("https://en.wikipedia.org/wiki/Foo_(bar)"), { raw: "https://en.wikipedia.org/wiki/Foo_(bar)", suffix: "" });

  const withPunct = renderText("Guarda (https://cdn.example/pic.jpg) e https://cdn.example/pic.jpg.");
  assert.match(withPunct, /class="media-frame"/);
  assert.equal(withPunct.match(/class="media-frame"/g).length, 1, "duplicate image URL is deduplicated");
  assert.doesNotMatch(withPunct, /<a\s+href=/, "image URL never renders as a link");

  const queryFormat = renderText("https://pbs.twimg.com/media/abc123?format=jpg&name=large https://primal.b-cdn.net/media-cache?s=o&u=https%3A%2F%2Fcdn.example%2Fphoto.webp");
  assert.match(queryFormat, /class="note-gallery" data-n="2"/);
  assert.doesNotMatch(queryFormat, /<a\s+href=/);

  const mixedGallery = renderText("https://cdn.example/a.png https://cdn.example/clip.mov");
  assert.match(mixedGallery, /class="note-gallery" data-n="2"/);
  assert.match(mixedGallery, /<img class="note-media"/);
  assert.match(mixedGallery, /<video class="note-media"/);
  assert.doesNotMatch(mixedGallery, /<a\s+href=/);

  const imetaJpg = renderText("https://cdn.example/blob", {
    event: { tags: [["imeta", "url https://cdn.example/blob", "m image/jpg", "dim 640x480"]] },
  });
  assert.match(imetaJpg, /class="media-frame"/);
  assert.doesNotMatch(imetaJpg, /<a\s+href=/);
});
