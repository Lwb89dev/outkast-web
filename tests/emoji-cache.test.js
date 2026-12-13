import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

// The emoji menus are built once and moved in and out of their popovers, so reopening them must hand back the very
// same buttons and images instead of creating (and re-decoding) new ones.
const dom = new JSDOM("<!doctype html><body></body>", { url: "https://outkast.app/" });
Object.assign(globalThis, { window: dom.window, document: dom.window.document });
Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });
const { mountEmojiBrowser } = await import("../src/ui/emoji-browser.js");
const { createReactionPicker } = await import("../src/ui/reaction-picker.js");

const click = (el) => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
const memory = () => { const data = new Map(); return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }; };
const outkastButtons = (host) => [...host.querySelectorAll(".outkast-grid button")];

test("the emoji browser keeps its OUTKAST images when the pack changes or the menu is closed and reopened", () => {
  const host = document.createElement("div"), popover = document.createElement("div");
  document.body.append(popover);
  const browser = mountEmojiBrowser(host, { storage: memory(), onPick() {}, onCustomPick() {} });
  popover.replaceChildren(host);
  click(host.querySelector('[data-emoji-kind="outkast"]'));
  const first = outkastButtons(host);
  assert.equal(first.length, 36);
  assert.ok(first.every((b) => b.querySelector("img")));

  click(host.querySelector('[data-emoji-kind="unicode"]'));
  click(host.querySelector('[data-emoji-kind="outkast"]'));
  assert.deepEqual(outkastButtons(host), first, "switching pack back and forth reuses the nodes");

  click(host.querySelector(".emoji-more"));
  assert.equal(outkastButtons(host).length, 72);
  assert.deepEqual(outkastButtons(host).slice(0, 36), first, "loading more keeps the images already shown");

  popover.replaceChildren(); // the menu is closed
  popover.replaceChildren(host); // and opened again
  browser.refresh();
  assert.deepEqual(outkastButtons(host).slice(0, 36), first, "reopening reuses the nodes");
});

test("reopening the emoji browser keeps the pack but drops a stale search", () => {
  const host = document.createElement("div");
  const browser = mountEmojiBrowser(host, { storage: memory(), onPick() {}, onCustomPick() {} });
  click(host.querySelector('[data-emoji-kind="outkast"]'));
  const search = host.querySelector(".emoji-search");
  search.value = "grin";
  search.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  assert.ok(outkastButtons(host).length < 36, "the search filters the pack");
  browser.refresh();
  assert.equal(search.value, "");
  assert.equal(host.querySelector('[data-emoji-kind="outkast"]').getAttribute("aria-pressed"), "true");
  assert.equal(outkastButtons(host).length, 36);
});

test("switching pictures off rebuilds the OUTKAST buttons as plain emoji, and back on as images", () => {
  const host = document.createElement("div");
  const browser = mountEmojiBrowser(host, { storage: memory(), onPick() {}, onCustomPick() {} });
  click(host.querySelector('[data-emoji-kind="outkast"]'));
  assert.ok(outkastButtons(host)[0].querySelector("img"));
  localStorage.setItem("outkast-privacy:media", "false");
  browser.refresh();
  assert.equal(outkastButtons(host)[0].querySelector("img"), null);
  assert.ok(outkastButtons(host)[0].textContent.length > 0);
  localStorage.removeItem("outkast-privacy:media");
  browser.refresh();
  assert.ok(outkastButtons(host)[0].querySelector("img"));
});

test("the reaction picker moves the same emoji browser into every panel it opens", async () => {
  const mine = { shortcode: "loaded_one", url: "https://cdn.example.org/a.png" };
  const pending = { shortcode: "pending_one", url: "https://cdn.example.org/b.png" };
  const library = { cached: () => [mine, pending], load: async () => [mine, pending], add: async () => [], remove: async () => [], installPack: async () => [] };
  const trigger = document.createElement("button");
  document.body.append(trigger);
  const picker = createReactionPicker({ getIdentity: () => "me", library, onPick() {} });
  const note = { id: "a".repeat(64), pubkey: "b".repeat(64), kind: 1 };
  const panel = () => document.querySelector(".reaction-picker");
  const personal = (name) => panel().querySelector(`[data-react-custom="${name}"]`);

  await picker.open(trigger, note);
  const host = panel().querySelector(".emoji-browser-host");
  click(panel().querySelector('[data-emoji-kind="outkast"]'));
  const faces = outkastButtons(panel());
  assert.equal(faces.length, 36);
  const loaded = personal("loaded_one"), notYet = personal("pending_one");
  assert.ok(loaded && notYet);
  loaded.querySelector("img").dataset.loaded = "true"; // what the avatar loader does once the picture is in

  click(panel().querySelector("[data-react-edit]"));
  assert.equal(personal("loaded_one"), loaded, "edit mode keeps the button");
  assert.ok(loaded.querySelector(".custom-emoji-remove"), "edit mode adds the remove badge to it");
  assert.equal(loaded.getAttribute("aria-label"), "Rimuovi :loaded_one:");
  click(panel().querySelector("[data-react-edit]"));
  assert.equal(loaded.querySelector(".custom-emoji-remove"), null);
  assert.equal(loaded.getAttribute("aria-label"), ":loaded_one:");

  picker.close({ focus: false });
  assert.equal(panel(), null);
  await picker.open(trigger, note);
  assert.equal(panel().querySelector(".emoji-browser-host"), host, "same browser");
  assert.deepEqual(outkastButtons(panel()), faces, "same OUTKAST images, still on the OUTKAST pack");
  assert.equal(personal("loaded_one"), loaded, "a picture that finished loading is kept");
  assert.notEqual(personal("pending_one"), notYet, "one cancelled mid-load is rebuilt so the loader sees it again");
  picker.close({ focus: false });
});
