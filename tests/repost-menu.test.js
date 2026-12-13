import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createRepostMenu } from "../src/ui/repost-menu.js";

test("repost menu opens on trigger, switches between Repost/Undo repost, quotes without stealing focus, and dismisses cleanly", () => {
  const dom = new JSDOM('<!doctype html><body><button type="button" data-repost="n1" aria-expanded="false">Repost</button><textarea id="note"></textarea></body>', { url: "https://outkast.test/" });
  const prev = { window: globalThis.window, document: globalThis.document, innerWidth: globalThis.innerWidth, innerHeight: globalThis.innerHeight };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, innerWidth: 1024, innerHeight: 768 });
  try {
    let reposted = false;
    const calls = [];
    const menu = createRepostMenu({
      isReposted: () => reposted,
      onRepost: (note) => { reposted = !reposted; calls.push(["repost", note.id]); },
      onQuote: (note) => { calls.push(["quote", note.id]); dom.window.document.querySelector("#note").focus(); },
    });
    const trigger = dom.window.document.querySelector("[data-repost]");
    const note = { id: "n1", pubkey: "p1", content: "hi" };

    menu.open(trigger, note);
    assert.equal(trigger.getAttribute("aria-expanded"), "true");
    assert.equal(dom.window.document.querySelectorAll('.repost-menu [role="menuitem"]').length, 2);
    assert.equal(dom.window.document.querySelector("[data-repost-confirm]").textContent, "Ripubblica");
    assert.equal(dom.window.document.querySelector("[data-repost-undo]"), null);
    assert.equal(calls.length, 0);

    // Clicking the same trigger toggles the menu closed and restores focus.
    menu.open(trigger, note);
    assert.equal(dom.window.document.querySelector(".repost-menu"), null);
    assert.equal(trigger.getAttribute("aria-expanded"), "false");
    assert.equal(dom.window.document.activeElement, trigger);

    // Confirming repost invokes onRepost and closes.
    menu.open(trigger, note);
    dom.window.document.querySelector("[data-repost-confirm]").click();
    assert.deepEqual(calls, [["repost", "n1"]]);
    assert.equal(dom.window.document.querySelector(".repost-menu"), null);

    // Once reposted, the menu offers Undo repost with the undo marker.
    menu.open(trigger, note);
    assert.equal(dom.window.document.querySelector("[data-repost-confirm]").textContent, "Annulla repost");
    assert.ok(dom.window.document.querySelector("[data-repost-undo]"));

    // Choosing Quote closes the menu and lets onQuote keep focus on the composer.
    dom.window.document.querySelector("[data-repost-quote]").click();
    assert.deepEqual(calls, [["repost", "n1"], ["quote", "n1"]]);
    assert.equal(dom.window.document.querySelector(".repost-menu"), null);
    assert.equal(dom.window.document.activeElement, dom.window.document.querySelector("#note"));
  } finally {
    Object.assign(globalThis, prev);
  }
});
