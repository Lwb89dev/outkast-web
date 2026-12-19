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

  // YouTube link + paired thumbnail link renders one video preview card with thumbnail, never two raw links.
  const yt = renderText("Guarda https://www.youtube.com/watch?v=dQw4w9WgXcQ https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
  assert.match(yt, /class="video-card"/);
  assert.match(yt, /data-avatar-src="https:\/\/i\.ytimg\.com\/vi\/dQw4w9WgXcQ\/hqdefault\.jpg"/);
  assert.equal((yt.match(/<a /g) || []).length, 1, "only the video card link exists, no raw text or thumbnail link");
  assert.doesNotMatch(yt, />https:\/\/www\.youtube\.com/);
  assert.doesNotMatch(yt, />https:\/\/i\.ytimg\.com/);

  // Direct video + imeta poster thumbnail suppresses any duplicate bare thumbnail URL in text.
  const mp4WithPoster = renderText("Clip https://cdn.example/clip.mp4 https://cdn.example/thumb.jpg", {
    event: { tags: [["imeta", "url https://cdn.example/clip.mp4", "m video/mp4", "image https://cdn.example/thumb.jpg"]] },
  });
  assert.match(mp4WithPoster, /<video class="note-media"[^>]*poster="https:\/\/cdn\.example\/thumb\.jpg"/);
  assert.doesNotMatch(mp4WithPoster, /<img/);
  assert.doesNotMatch(mp4WithPoster, /<a\s+href=/);

  // HLS .m3u8 with imeta poster renders a video preview card instead of raw links.
  const hls = renderText("Live https://cdn.example/stream.m3u8", {
    event: { tags: [["imeta", "url https://cdn.example/stream.m3u8", "m application/vnd.apple.mpegurl", "image https://cdn.example/live.jpg"]] },
  });
  assert.match(hls, /class="video-card"/);
  assert.match(hls, /data-avatar-src="https:\/\/cdn\.example\/live\.jpg"/);
});

test("audio in any format renders the lazy player, from imeta, an alias or the link extension", async () => {
  const { normalizeMediaType, audioTypeFromName } = await import("../src/lib/media-urls.js");
  assert.equal(normalizeMediaType("audio/x-flac"), "audio/flac");
  assert.equal(normalizeMediaType("audio/opus"), "audio/ogg");
  assert.equal(normalizeMediaType("audio/x-ms-wma"), "audio/x-ms-wma");
  assert.equal(normalizeMediaType("audio/<script>"), null);
  assert.equal(audioTypeFromName("Registrazione.AIFF"), "audio/aiff");
  assert.equal(audioTypeFromName("note.txt"), null);

  const links = renderText("https://cdn.example/a.flac https://cdn.example/b.opus https://cdn.example/c.m4a");
  assert.equal(links.match(/data-audio-player/g).length, 3);
  assert.match(links, /data-type="audio\/flac"/);
  assert.doesNotMatch(links, /<audio|<a\s+href=/, "nothing is fetched before play and audio is never a bare link");
  // A Blossom blob without extension is audio when imeta says so, with its size shown.
  const hash = "ab".repeat(32);
  const blob = renderText(`https://cdn.example/${hash}`, {
    event: { tags: [["imeta", `url https://cdn.example/${hash}`, "m audio/x-wav", "size 3145728"]] },
  });
  assert.match(blob, /data-type="audio\/wav"[^>]*data-size="3145728"/);
  assert.match(blob, /WAV · 3,0 MB/);
  // Short, generic extensions stay links.
  assert.doesNotMatch(renderText("https://example.com/guida.it"), /data-audio-player/);
});
