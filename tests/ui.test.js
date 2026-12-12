import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "vite";
import { webcrypto } from "node:crypto";
import { JSDOM } from "jsdom";
import {
  generateSecretKey,
  getPublicKey,
  finalizeEvent,
  nip44,
  matchFilter,
} from "nostr-tools";

const tick = () => new Promise((resolve) => setTimeout(resolve, 30));
test("client navigation, identity, search, replies and deletion with simulated relays", async () => {
  const key = generateSecretKey(),
    pubkey = getPublicKey(key),
    events = [];
  const note = finalizeEvent(
    {
      kind: 1,
      created_at: Math.floor(Date.now() / 1000),
      tags: [],
      content: "hello test https://example.org/a.png",
    },
    key,
  );
  const privateBookmark = "af".repeat(32);
  const listEvent = finalizeEvent(
    {
      kind: 10003,
      created_at: Math.floor(Date.now() / 1000),
      tags: [["e", note.id]],
      content: nip44.encrypt(
        JSON.stringify([["e", privateBookmark]]),
        nip44.getConversationKey(key, pubkey),
      ),
    },
    key,
  );
  const otherKey = generateSecretKey(),
    other = getPublicKey(otherKey);
  const profile = finalizeEvent(
    {
      kind: 0,
      created_at: 100,
      tags: [],
      content: JSON.stringify({ name: "Tester", nip05: "tester@example.org" }),
    },
    key,
  );
  const notification = finalizeEvent(
    {
      kind: 7,
      created_at: 110,
      tags: [
        ["p", pubkey],
        ["e", note.id],
      ],
      content: "+",
    },
    otherKey,
  );
  const article = finalizeEvent(
    {
      kind: 30023,
      created_at: 100,
      tags: [
        ["d", "test-article"],
        ["title", "Test article"],
      ],
      content: "test article body",
    },
    key,
  );
  const fixture = new Map(
    [note, listEvent, profile, notification, article].map((e) => [e.id, e]),
  );
  const errors = [];
  const dom = new JSDOM('<div id="app"></div>', {
    url: "http://localhost",
    runScripts: "outside-only",
  });
  const w = dom.window;
  Object.defineProperty(w, "crypto", { value: webcrypto });
  Object.assign(w, {
    requestAnimationFrame: (fn) =>
      w.setTimeout(() => fn(w.performance.now()), 0),
    cancelAnimationFrame: (id) => w.clearTimeout(id),
    TextEncoder,
    TextDecoder,
    fetch: () =>
      Promise.resolve({
        ok: true,
        json: async () => ({ names: { tester: pubkey } }),
      }),
    console,
  });
  class Socket {
    static OPEN = 1;
    static CONNECTING = 0;
    static CLOSED = 3;
    constructor() {
      this.readyState = 0;
      queueMicrotask(() => {
        this.readyState = 1;
        this.onopen?.();
      });
    }
    send(raw) {
      const [type, id, filter] = JSON.parse(raw);
      if (type === "REQ")
        queueMicrotask(() => {
          for (const event of fixture.values())
            if (matchFilter(filter, event))
              this.onmessage?.({ data: JSON.stringify(["EVENT", id, event]) });
          this.onmessage?.({ data: JSON.stringify(["EOSE", id]) });
        });
      if (type === "EVENT") {
        events.push(id);
        fixture.set(id.id, id);
        queueMicrotask(() =>
          this.onmessage?.({ data: JSON.stringify(["OK", id.id, true, ""]) }),
        );
      }
    }
    close() {
      this.readyState = 3;
      this.onclose?.();
    }
  }
  w.WebSocket = Socket;
  w.nostr = {
    getPublicKey: async () => pubkey,
    nip44: {
      encrypt: async (p, s) =>
        nip44.encrypt(s, nip44.getConversationKey(key, p)),
      decrypt: async (p, s) =>
        nip44.decrypt(s, nip44.getConversationKey(key, p)),
    },
    signEvent: async (e) =>
      w.JSON.parse(
        JSON.stringify(finalizeEvent(JSON.parse(JSON.stringify(e)), key)),
      ),
  };
  w.addEventListener("error", (e) => errors.push(e.error));
  // jsdom evaluates classic scripts. Inline imports in this in-memory test
  // build; real split chunks and their loading are covered by Playwright.
  const { output } = await build({
    configFile: false,
    logLevel: "silent",
    build: {
      write: false,
      rollupOptions: { output: { format: "iife", inlineDynamicImports: true } },
    },
  });
  w.eval(output.find((chunk) => chunk.isEntry).code);
  await tick();
  const click = (s) => {
    const el = w.document.querySelector(s);
    assert.ok(el, s);
    el.click();
  };
  assert.match(w.document.querySelector("#feed").textContent, /hello test/);
  click("#login");
  await tick();
  // Polls stay visible in the feed, but there is no dedicated navigation entry.
  assert.equal(w.document.querySelector('[data-view="polls"]'), null);
  for (const view of [
    "following",
    "discover",
    "articles",
    "communities",
    "bookmarks",
    "notifications",
    "messages",
    "nwc",
    "settings",
    "relays",
    "global",
  ]) {
    click(`[data-view="${view}"]`);
    await tick();
    assert.ok(w.document.querySelector("#content").textContent);
  }
  click('[data-view="notifications"]');
  assert.match(
    w.document.querySelector("#notifications-badge").textContent,
    /1/,
  );
  click("#notification-read-all");
  assert.equal(
    w.document.querySelector("#notifications-badge").textContent,
    "",
  );
  click('[data-view="global"]');
  await tick();
  click("[data-like]");
  await tick();
  assert.equal(
    w.document.querySelector("[data-like]").getAttribute("aria-pressed"),
    "true",
  );
  click("[data-like]");
  await tick();
  assert.equal(
    w.document.querySelector("[data-like]").getAttribute("aria-pressed"),
    "false",
  );
  if (!w.HTMLDialogElement.prototype.showModal)
    w.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
  if (!w.HTMLDialogElement.prototype.close)
    w.HTMLDialogElement.prototype.close = function () {
      this.dispatchEvent(new w.Event("close"));
    };
  click('[data-view="bookmarks"]');
  click("#manage-bookmarks");
  click("#list-load");
  await tick();
  assert.equal(
    w.document.querySelector("#list-editor").elements.private.value,
    privateBookmark,
  );
  assert.deepEqual(
    JSON.parse(w.localStorage.getItem("outkast-bookmarks:" + pubkey)),
    [note.id],
  );
  click("#list-close");
  click('[data-view="discover"]');
  w.document.querySelector("#search-input").value = "test";
  w.document.querySelector("#search-form").requestSubmit();
  await tick();
  assert.match(w.document.querySelector("#feed").textContent, /hello test/);
  assert.match(
    w.document.querySelector("#search-results").textContent,
    /Test article/,
  );
  click("[data-quote]");
  assert.match(w.document.querySelector("#note").value, /nostr:nevent/);
  click('[data-view="global"]');
  assert.match(w.document.querySelector("#note").value, /nostr:nevent/);
  w.document.querySelector("#note").value = "persist this draft";
  w.document.querySelector("#note").dispatchEvent(new w.Event("input"));
  click('[data-view="discover"]');
  assert.equal(w.document.querySelector("#note").value, "persist this draft");
  w.document.querySelector("#search-input").value = "tester@example.org";
  w.document.querySelector("#search-form").requestSubmit();
  await tick();
  assert.match(w.document.querySelector("#content").textContent, /Tester/);
  click("#verify-nip05");
  await tick();
  assert.match(
    w.document.querySelector("#nip05-status").textContent,
    /corrispondente/,
  );
  click('[data-view="discover"]');
  await tick();
  click("[data-reply]");
  w.document.querySelector("#note").value = "a reply";
  click("#publish");
  await tick();
  assert.ok(
    events.some(
      (e) =>
        e.kind === 1 &&
        e.content === "a reply" &&
        e.tags.some((t) => t[0] === "e" && t[1] === note.id),
    ),
  );
  click("[data-delete]");
  await tick();
  assert.ok(events.some((e) => e.kind === 5));
  click("#login");
  await tick();
  assert.equal(w.document.querySelector("#login").textContent, "Connetti");
  assert.deepEqual(errors, []);
  dom.window.close();
});
