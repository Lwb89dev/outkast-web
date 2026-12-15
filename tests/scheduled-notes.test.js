import { test } from "node:test";
import assert from "node:assert/strict";
import { createScheduledNotes, dueEvent, pollEnded, GRACE_MS, MAX_QUEUED } from "../src/services/scheduled-notes.js";
import { emptyDraft, buildNote, readDraft, draftStorageKey, isEmptyDraft } from "../src/services/drafts.js";

const OWNER = "c".repeat(64);
const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), map };
};
let n = 0;
const make = (clock) => {
  const storage = memory();
  return { storage, queue: createScheduledNotes({ storage, now: () => clock.t, random: () => "id" + String(++n).padStart(10, "0") }) };
};
const event = (content = "ciao") => ({ kind: 1, tags: [["t", "nostr"]], content });

test("a scheduled note is kept per identity and sorted by time", () => {
  const clock = { t: 1_000_000 };
  const { queue } = make(clock);
  queue.add(OWNER, { due: clock.t + 3_600_000, event: event("dopo") });
  queue.add(OWNER, { due: clock.t + 120_000, event: event("prima") });
  assert.deepEqual(queue.list(OWNER).map((i) => i.template.content), ["prima", "dopo"]);
  assert.deepEqual(queue.list("d".repeat(64)), []);
});

test("scheduling needs a real identity and a time between a minute and a year ahead", () => {
  const clock = { t: 5_000_000 };
  const { queue } = make(clock);
  assert.throws(() => queue.add("", { due: clock.t + 120_000, event: event() }), /identità/);
  assert.throws(() => queue.add(OWNER, { due: clock.t + 10_000, event: event() }), /minuto/);
  assert.throws(() => queue.add(OWNER, { due: clock.t - 1, event: event() }), /minuto/);
  assert.throws(() => queue.add(OWNER, { due: clock.t + 400 * 24 * 3600 * 1000, event: event() }), /anno/);
  assert.throws(() => queue.add(OWNER, { due: NaN, event: event() }), /minuto/);
});

test("a due note goes out by itself, a long-overdue one waits for a person", () => {
  const clock = { t: 10_000_000 };
  const { queue } = make(clock);
  queue.add(OWNER, { due: clock.t + 120_000, event: event("a") });
  queue.add(OWNER, { due: clock.t + 130_000, event: event("b") });
  queue.add(OWNER, { due: clock.t + 9_000_000, event: event("c") });
  assert.deepEqual(queue.due(OWNER), { ready: [], missed: [] });
  clock.t += 125_000;
  assert.deepEqual(queue.due(OWNER).ready.map((i) => i.template.content), ["a"]);
  clock.t += GRACE_MS + 60_000; // the computer slept through it
  const { ready, missed } = queue.due(OWNER);
  assert.deepEqual(ready, []);
  assert.deepEqual(missed.map((i) => i.template.content), ["a", "b"]);
  assert.equal(queue.list(OWNER).length, 3);
});

test("take() hands the note over exactly once, so a double timer cannot publish it twice", () => {
  const clock = { t: 1_000_000 };
  const { queue } = make(clock);
  const { id } = queue.add(OWNER, { due: clock.t + 120_000, event: event() });
  assert.ok(queue.take(OWNER, id));
  assert.equal(queue.take(OWNER, id), null);
  assert.deepEqual(queue.list(OWNER), []);
});

test("the queue is bounded and ignores corrupt storage", () => {
  const clock = { t: 1_000_000 };
  const { queue, storage } = make(clock);
  for (let i = 0; i < MAX_QUEUED; i++) queue.add(OWNER, { due: clock.t + 120_000 + i, event: event("n" + i) });
  assert.throws(() => queue.add(OWNER, { due: clock.t + 999_999, event: event() }), /troppe/);
  storage.setItem("outkast-scheduled:" + OWNER, "{not json");
  assert.deepEqual(queue.list(OWNER), []);
  storage.setItem("outkast-scheduled:" + OWNER, JSON.stringify([{ id: "../evil", due: 1, template: {} }, { id: "okokokokok", due: 5, template: { kind: 9, tags: [], content: "" } }]));
  assert.deepEqual(queue.list(OWNER), [], "a kind that is not a note or a poll is dropped");
});

test("the signed event is built at send time with the current time, never a stored signature", () => {
  const item = { id: "x", due: 1, template: { kind: 1, tags: [["t", "a"]], content: "ciao" } };
  const built = dueEvent(item, OWNER, 1_700_000_000_000);
  assert.equal(built.created_at, 1_700_000_000);
  assert.equal(built.pubkey, OWNER);
  assert.ok(!("sig" in built) && !("id" in built));
});

test("a scheduled poll that closes before it is sent is detected", () => {
  const item = { template: { kind: 1068, tags: [["endsAt", "1000"]], content: "?" } };
  assert.equal(pollEnded(item, 2_000_000), true);
  assert.equal(pollEnded(item, 500_000), false);
  assert.equal(pollEnded({ template: { kind: 1, tags: [], content: "" } }), false);
});

test("drafts keep a separate slot for each conversation and for the home composer", () => {
  const storage = memory();
  assert.equal(draftStorageKey(OWNER), "outkast-draft:" + OWNER);
  assert.equal(draftStorageKey(OWNER, "thread:" + "e".repeat(64)), "outkast-draft:" + OWNER + ":thread:" + "e".repeat(64));
  storage.setItem(draftStorageKey(OWNER), JSON.stringify({ ...emptyDraft(), text: "nota nuova" }));
  storage.setItem(draftStorageKey(OWNER, "thread:1"), JSON.stringify({ ...emptyDraft(), text: "risposta a metà" }));
  assert.equal(readDraft(storage, OWNER).text, "nota nuova");
  assert.equal(readDraft(storage, OWNER, "thread:1").text, "risposta a metà");
  assert.equal(readDraft(storage, OWNER, "thread:2").text, "");
  assert.ok(isEmptyDraft(emptyDraft()));
});

test("quote drafts keep the reference outside the editable text and publish it without reply markers", () => {
  const storage = memory(), target = { id: "e".repeat(64), pubkey: "f".repeat(64) };
  const draft = { ...emptyDraft(), text: "Il mio commento", quote: target };
  const context = "quote:" + target.id;
  storage.setItem(draftStorageKey(OWNER, context), JSON.stringify(draft));
  const restored = readDraft(storage, OWNER, context);
  assert.equal(restored.text, "Il mio commento");
  assert.deepEqual(restored.quote, target);
  assert.equal(isEmptyDraft({ ...emptyDraft(), quote: target }), false);
  assert.equal(readDraft(storage, OWNER).text, "");
  const event = buildNote(restored, OWNER);
  assert.match(event.content, /^Il mio commento\n\nnostr:nevent1/);
  assert.deepEqual(event.tags.filter((t) => t[0] === "q").map((t) => [t[1], t[3]]), [[target.id, target.pubkey]]);
  assert.equal(event.tags.some((t) => t[0] === "e"), false);
  assert.match(buildNote({ ...emptyDraft(), quote: target }, OWNER).content, /^nostr:nevent1/);
  assert.throws(() => buildNote({ ...draft, reply: target }, OWNER), /citazione/);
});

test("a draft with a poll builds a poll event and refuses to be a reply", () => {
  const future = new Date(Date.now() + 86_400_000);
  const pad = (v) => String(v).padStart(2, "0");
  const ends = `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T${pad(future.getHours())}:${pad(future.getMinutes())}`;
  const draft = { ...emptyDraft(), text: "Pizza o pasta? #cibo", poll: { options: ["Pizza", "Pasta", ""], type: "singlechoice", ends } };
  const poll = buildNote(draft, OWNER, { relays: ["wss://relay.example.org"] });
  assert.equal(poll.kind, 1068);
  assert.equal(poll.content, "Pizza o pasta? #cibo");
  assert.deepEqual(poll.tags.filter((t) => t[0] === "option").map((t) => t[2]), ["Pizza", "Pasta"]);
  assert.ok(poll.tags.some((t) => t[0] === "t" && t[1] === "cibo"));
  assert.ok(poll.tags.some((t) => t[0] === "endsAt"));
  assert.throws(() => buildNote({ ...draft, reply: { id: "1".repeat(64), pubkey: OWNER, tags: [] } }, OWNER, { relays: ["wss://relay.example.org"] }), /risposta/);
  assert.throws(() => buildNote({ ...draft, poll: { ...draft.poll, options: ["Solo una"] } }, OWNER, { relays: ["wss://relay.example.org"] }), /due a venti/);
});
