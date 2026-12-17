import { test } from "node:test";
import assert from "node:assert/strict";
import { nip19 } from "nostr-tools";

const ID = "a".repeat(64);
const AUTHOR = "b".repeat(64);
const quoted = {
  id: ID,
  pubkey: AUTHOR,
  kind: 1,
  created_at: Math.floor(Date.now() / 1000) - 7200,
  tags: [],
  content: "Un buon sistema ti dice cosa non può fare. https://example.org/x.png #nostr",
};

async function loadContent({ events = {}, hidden = () => false, requested = [] } = {}) {
  const mod = await import("../src/lib/content.js");
  mod.configureContent({
    getProfile: () => ({ name: "Sofia", picture: "https://example.org/sofia.png" }),
    requestProfile() {},
    getEvent: (id) => events[id] || null,
    requestEvent: (id) => requested.push(id),
    isHidden: hidden,
  });
  return mod;
}

test("a quoted note renders as a framed card with author, time and text", async () => {
  const { renderText } = await loadContent({ events: { [ID]: quoted } });
  const html = renderText("Sono d'accordo nostr:" + nip19.neventEncode({ id: ID }), { event: { tags: [], content: "" } });
  assert.match(html, /class="quote-card"/);
  assert.match(html, /quote-head/);
  assert.match(html, />Sofia</);
  assert.match(html, /Un buon sistema ti dice cosa non può fare\./);
  assert.match(html, /Nota citata/);
  assert.match(html, /<time class="note-time"/);
  assert.doesNotMatch(html, /nevent1/, "the raw reference does not stay in the text");
});

test("the card shows the first picture of the quoted note", async () => {
  const { renderText } = await loadContent({ events: { [ID]: quoted } });
  const html = renderText("nostr:" + nip19.noteEncode(ID), { event: { tags: [], content: "" } });
  assert.match(html, /class="quote-thumb"/);
  assert.match(html, /https:\/\/example\.org\/x\.png/);
});

test("a note quoted only through a q tag still gets its frame, pending until the note arrives", async () => {
  const requested = [];
  const { renderText } = await loadContent({ requested });
  const event = { tags: [["q", ID]], content: "Che ne pensate?" };
  const pending = renderText(event.content, { event });
  assert.match(pending, /quote-card is-pending/);
  assert.deepEqual(requested, [ID]);

  const { renderText: again } = await loadContent({ events: { [ID]: quoted } });
  assert.match(again(event.content, { event }), /class="quote-card"/);
});

test("a reference in the text and a q tag for the same note make one card", async () => {
  const { renderText } = await loadContent({ events: { [ID]: quoted } });
  const event = { tags: [["q", ID]], content: "nostr:" + nip19.noteEncode(ID) };
  const html = renderText(event.content, { event });
  assert.equal((html.match(/quote-card/g) || []).length, 1);
});

test("a quoted note from a muted author is not shown", async () => {
  const { renderText } = await loadContent({ events: { [ID]: quoted }, hidden: (e) => e.pubkey === AUTHOR });
  const html = renderText("nostr:" + nip19.noteEncode(ID), { event: { tags: [], content: "" } });
  assert.match(html, /Nota nascosta/);
  assert.doesNotMatch(html, /Un buon sistema/);
});

test("a sensitive quoted note does not leak its text or picture into the card", async () => {
  const sensitive = { ...quoted, tags: [["content-warning", "nsfw"]] };
  const { renderText } = await loadContent({ events: { [ID]: sensitive } });
  const html = renderText("nostr:" + nip19.noteEncode(ID), { event: { tags: [], content: "" } });
  assert.match(html, /Contenuto sensibile/);
  assert.doesNotMatch(html, /Un buon sistema|quote-thumb/);
});

test("quote cards escape what they show", async () => {
  const hostile = { ...quoted, content: '<img src=x onerror=alert(1)> "quoted"' };
  const { renderText } = await loadContent({ events: { [ID]: hostile } });
  const html = renderText("nostr:" + nip19.noteEncode(ID), { event: { tags: [], content: "" } });
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x/);
});

test("inline nevent references in notes render a pending quote card while fetching instead of a bare link", async () => {
  const requested = [];
  const { renderText } = await loadContent({ requested });
  const event = { tags: [], content: "Guarda NOSTR:" + nip19.neventEncode({ id: ID }).toUpperCase() };
  const pending = renderText(event.content, { event });
  assert.match(pending, /class="quote-card is-pending"/);
  assert.doesNotMatch(pending, /class="nostr-reference"/);
  assert.deepEqual(requested, [ID]);

  const pic = { id: ID, pubkey: AUTHOR, kind: 20, created_at: quoted.created_at, tags: [["title", "Foto"], ["imeta", "url https://example.org/pic.jpg", "m image/jpeg"]], content: "Tramonto" };
  const { renderText: renderLoaded } = await loadContent({ events: { [ID]: pic } });
  const loaded = renderLoaded(event.content, { event });
  assert.match(loaded, /class="quote-card"/);
  assert.match(loaded, /Foto — Tramonto/);
  assert.match(loaded, /https:\/\/example\.org\/pic\.jpg/);
});

test("nevent and q tag relay/author hints are forwarded to requestEvent and kind 21/9802/6 quotes render as cards", async () => {
  const calls = [];
  const mod = await import("../src/lib/content.js");
  mod.configureContent({
    getProfile: () => ({ name: "Alex" }),
    requestProfile() {},
    getEvent: () => null,
    requestEvent: (id, hints) => calls.push({ id, hints }),
    isHidden: () => false,
  });
  const nevent = nip19.neventEncode({ id: ID, relays: ["wss://relay.ditto.pub"], author: AUTHOR });
  mod.renderText("Check nostr:" + nevent, { event: { tags: [["q", ID, "wss://relay.example"]], content: "Check nostr:" + nevent } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].id, ID);
  assert.deepEqual(calls[0].hints.relays, ["wss://relay.ditto.pub", "wss://relay.example"]);
  assert.equal(calls[0].hints.author, AUTHOR);

  const highlight = { id: ID, pubkey: AUTHOR, kind: 9802, created_at: quoted.created_at, tags: [], content: "Frase evidenziata" };
  const { renderText: renderHighlight } = await loadContent({ events: { [ID]: highlight } });
  const html = renderHighlight("nostr:" + nevent, { event: { tags: [], content: "" } });
  assert.match(html, /class="quote-card"/);
  assert.match(html, /Frase evidenziata/);
});
