import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { noteActions } from "../src/ui/shell.js";
import { updateNoteReaction } from "../src/ui/note-reaction.js";

test("a reaction shows the selected custom or Unicode emoji, updates while active and restores the heart on deletion", (t) => {
  const dom = new JSDOM("");
  const previous = globalThis.document;
  globalThis.document = dom.window.document;
  t.after(() => { globalThis.document = previous; dom.window.close(); });
  dom.window.document.body.innerHTML = noteActions({ id: "a".repeat(64) }, { saved: false });
  const button = dom.window.document.querySelector(".act-like");
  const reaction = { kind: 7, id: "first", content: ":frog:", tags: [["emoji", "frog", "https://cdn.example.org/frog.png"]] };
  updateNoteReaction(button, reaction);
  const picture = button.querySelector("img");
  assert.equal(picture.dataset.avatarSrc, "https://cdn.example.org/frog.png");
  assert.equal(picture.alt, ":frog:");
  updateNoteReaction(button, reaction);
  assert.equal(button.querySelector("img"), picture);
  updateNoteReaction(button, { ...reaction, id: "second", content: "🔥", tags: [] });
  assert.equal(button.querySelector(".reaction-symbol").textContent, "🔥");
  assert.equal(button.querySelector("img"), null);
  updateNoteReaction(button, undefined);
  assert.ok(button.querySelector("svg"));
  updateNoteReaction(button, { ...reaction, id: "unsafe", content: "<img src=x onerror=alert(1)>" });
  assert.equal(button.querySelector("img"), null);
});
