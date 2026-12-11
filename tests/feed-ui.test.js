import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { updateFeed } from "../src/ui/feed.js";
test("incoming notes preserve existing media and menus while changed or removed cards update", () => {
  const dom = new JSDOM('<div id="feed"></div>');
  const feed = dom.window.document.querySelector("#feed");
  const card = (id, text) =>
    `<article data-note-id="${id}"><p>${text}</p><details><summary>Altro</summary><button>Rispondi</button></details></article>`;
  const first = card("a", "Una nota");
  updateFeed(feed, first);
  const original = feed.firstElementChild;
  original.querySelector("details").open = true;
  const media = dom.window.document.createElement("video");
  original.append(media);
  updateFeed(feed, card("b", "Nuova nota") + first);
  assert.equal(feed.children[1], original);
  assert.equal(original.querySelector("video"), media);
  assert.equal(original.querySelector("details").open, true);
  updateFeed(feed, card("a", "Nota eliminata dall’autore"));
  assert.equal(feed.children.length, 1);
  assert.match(feed.textContent, /eliminata/);
  assert.equal(feed.querySelector("video"), null);
  dom.window.close();
});
