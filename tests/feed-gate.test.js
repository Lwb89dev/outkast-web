import { test } from "node:test";
import assert from "node:assert/strict";
import { createFeedGate } from "../src/services/feed-gate.js";

const me = "a".repeat(64);
const other = "b".repeat(64);
const note = (id, created_at, pubkey = other) => ({ id, created_at, pubkey });
const ids = (out) => out.notes.map((n) => n.id);
const clock = () => {
  const c = { t: 1_000_000 };
  c.now = () => c.t;
  return c;
};

test("a freshly loaded timeline settles after the stored history, then holds still", () => {
  const c = clock();
  const gate = createFeedGate({ settleMs: 3500, quietMs: 700, now: c.now });
  const first = [note("n3", 300), note("n2", 200), note("n1", 100)];
  assert.equal(gate.update("home", first).phase, "loading");
  gate.endOfStoredEvents();
  c.t += 800;
  const settled = gate.update("home", first);
  assert.equal(settled.phase, "frozen");
  // Newer notes, an older one arriving late and a re-ranking must not move anything.
  const later = [note("n6", 600), note("n3", 300), note("n5", 250), note("n2", 200), note("n4", 150), note("n1", 100)];
  const out = gate.update("home", later);
  assert.deepEqual(ids(out), ["n3", "n2", "n1"]);
  assert.equal(out.pending, 3);
  assert.equal(gate.pending("home", later), 3);
});

test("it also freezes on a hard cap when relays never go quiet", () => {
  const c = clock();
  const gate = createFeedGate({ settleMs: 3500, now: c.now });
  const list = (n) => Array.from({ length: n }, (_, i) => note("x" + (n - i), 1000 + n - i));
  assert.equal(gate.update("home", list(2)).phase, "loading");
  c.t += 2000;
  assert.equal(gate.update("home", list(3)).phase, "loading");
  c.t += 1600;
  assert.equal(gate.update("home", list(4)).phase, "frozen");
});

test("an empty list is never frozen (otherwise it would hide everything that follows)", () => {
  const c = clock();
  const gate = createFeedGate({ now: c.now });
  gate.endOfStoredEvents();
  c.t += 60_000;
  assert.equal(gate.update("home", []).phase, "loading");
  assert.deepEqual(ids(gate.update("home", [note("a", 1)])), ["a"]);
});

test("refresh loads the latest at once and clears the pending count", () => {
  const c = clock();
  const gate = createFeedGate({ now: c.now });
  gate.refresh("home");
  assert.equal(gate.update("home", [note("n1", 100)]).phase, "frozen");
  const more = [note("n2", 200), note("n1", 100)];
  assert.equal(gate.update("home", more).pending, 1);
  gate.refresh("home");
  const out = gate.update("home", more);
  assert.deepEqual(ids(out), ["n2", "n1"]);
  assert.equal(out.pending, 0);
});

test("the person's own fresh notes are never held back, other people's still are", () => {
  const c = clock();
  const gate = createFeedGate({ now: c.now });
  gate.refresh("home");
  gate.update("home", [note("n1", Math.floor(c.t / 1000) - 50)], { identity: me });
  const nowSeconds = Math.floor(c.t / 1000);
  const out = gate.update(
    "home",
    [note("mine", nowSeconds + 5, me), note("theirs", nowSeconds + 4), note("n1", nowSeconds - 50)],
    { identity: me },
  );
  assert.deepEqual(ids(out), ["mine", "n1"]);
  assert.equal(out.pending, 1);
});

test("deleted or muted notes leave a frozen list; older pages join the end without counting as new", () => {
  const c = clock();
  const gate = createFeedGate({ now: c.now });
  gate.refresh("home");
  gate.update("home", [note("n3", 300), note("n2", 200), note("n1", 100)]);
  assert.deepEqual(ids(gate.update("home", [note("n3", 300), note("n1", 100)])), ["n3", "n1"]);
  const older = [note("o2", 90), note("o1", 80)];
  const all = [note("n3", 300), note("n1", 100), ...older];
  assert.equal(gate.update("home", all).pending, 0, "older notes are not 'new'");
  gate.append("home", older);
  assert.deepEqual(ids(gate.update("home", all)), ["n3", "n1", "o2", "o1"]);
});

test("each view and each account keeps its own state; reset starts over", () => {
  const c = clock();
  const gate = createFeedGate({ now: c.now });
  gate.refresh("home|alice");
  gate.update("home|alice", [note("n1", 100)]);
  assert.equal(gate.isFrozen("home|alice"), true);
  assert.equal(gate.isFrozen("home|bob"), false);
  gate.reset();
  assert.equal(gate.isFrozen("home|alice"), false);
});

test("freeze locks a loading list immediately on scroll and isPinned protects displayed posts from eviction", () => {
  const c = clock();
  const gate = createFeedGate({ settleMs: 3500, now: c.now });
  const initial = [note("n3", 300), note("n2", 200), note("n1", 100)];
  assert.equal(gate.update("home", initial).phase, "loading");
  assert.equal(gate.freeze("home"), true);
  assert.equal(gate.isFrozen("home"), true);
  assert.equal(gate.isPinned("n3"), true);
  assert.equal(gate.isPinned("n999"), false);
  // New arrivals after freeze while scrolling never displace or drop the visible posts.
  const out = gate.update("home", [note("n4", 400), ...initial]);
  assert.deepEqual(ids(out), ["n3", "n2", "n1"]);
  assert.equal(out.pending, 1);
});

// "Per te" is ranked by score, so a note that just arrived can rank far down. Asking for the latest must still
// put what arrived in front, newest first, and leave everything the person already has exactly where it was.
test("keepOrder refresh puts the arrivals in front and keeps the rest of the list as it was", () => {
  const c = clock();
  const gate = createFeedGate({ now: c.now });
  gate.refresh("home");
  // Ranked, not chronological: the oldest note leads.
  const shown = [note("hot", 100), note("mid", 300), note("new1", 200)];
  assert.deepEqual(ids(gate.update("home", shown)), ["hot", "mid", "new1"]);
  // Two notes arrive, and the ranking would bury both below the popular ones.
  const ranked = [note("hot", 100), note("mid", 300), note("a", 900), note("new1", 200), note("b", 950)];
  assert.equal(gate.update("home", ranked).pending, 2);
  gate.refresh("home", { keepOrder: true });
  const out = gate.update("home", ranked, { limit: 40 });
  assert.deepEqual(ids(out), ["b", "a", "hot", "mid", "new1"]);
  assert.equal(out.pending, 0);
  assert.equal(out.phase, "frozen");
  // Nothing is pending afterwards, and a later arrival is counted again.
  assert.equal(gate.update("home", ranked).pending, 0);
  assert.equal(gate.update("home", [note("z", 990), ...ranked]).pending, 1);
});

test("keepOrder with nothing new changes nothing, and what the limit trims is not counted as new", () => {
  const c = clock();
  const gate = createFeedGate({ now: c.now });
  gate.refresh("home");
  const list = [note("n4", 400), note("n3", 300), note("n2", 200), note("n1", 100)];
  gate.update("home", list, { limit: 3 });
  gate.refresh("home", { keepOrder: true });
  assert.deepEqual(ids(gate.update("home", list, { limit: 3 })), ["n4", "n3", "n2"]);
  // A newcomer pushes the oldest one off a three-note screen: the trimmed note must not come back as "new".
  const more = [note("n5", 500), ...list];
  assert.equal(gate.update("home", more, { limit: 3 }).pending, 1);
  gate.refresh("home", { keepOrder: true });
  const out = gate.update("home", more, { limit: 3 });
  assert.deepEqual(ids(out), ["n5", "n4", "n3"]);
  assert.equal(out.pending, 0);
  assert.equal(gate.update("home", more, { limit: 3 }).pending, 0);
});

test("keepOrder drops what is no longer allowed, and a view that was never frozen just loads", () => {
  const c = clock();
  const gate = createFeedGate({ now: c.now });
  gate.refresh("home");
  gate.update("home", [note("n2", 200), note("n1", 100)]);
  gate.refresh("home", { keepOrder: true });
  assert.deepEqual(ids(gate.update("home", [note("n1", 100), note("n3", 300)])), ["n3", "n1"]);
  gate.refresh("fresh", { keepOrder: true }); // nothing to keep: behaves like a plain refresh
  assert.deepEqual(ids(gate.update("fresh", [note("x2", 20), note("x1", 10)])), ["x2", "x1"]);
});

test("without keepOrder a refresh still re-ranks everything (Trending)", () => {
  const c = clock();
  const gate = createFeedGate({ now: c.now });
  gate.refresh("t");
  gate.update("t", [note("a", 100), note("b", 200)]);
  gate.refresh("t");
  assert.deepEqual(ids(gate.update("t", [note("c", 50), note("a", 100), note("b", 200)])), ["c", "a", "b"]);
});

test("infinite scroll pulls buffered older notes without swallowing live arrivals or inflating pending", () => {
  const c = clock();
  const nowSec = Math.floor(c.t / 1000);
  const gate = createFeedGate({ now: c.now });
  gate.refresh("home");
  const initial = [
    note("n5", nowSec - 10),
    note("n4", nowSec - 20),
    note("n3", nowSec - 30),
    note("n2", nowSec - 40),
    note("n1", nowSec - 50),
  ];
  // Freeze the first 2 notes; n3..n1 remain buffered below the fold.
  assert.deepEqual(ids(gate.update("home", initial, { limit: 2 })), ["n5", "n4"]);
  // A fresh arrival comes in after freezing; another older note also arrives.
  const withArrival = [note("live", nowSec + 5), ...initial, note("n0", nowSec - 60)];
  assert.equal(gate.update("home", withArrival, { limit: 2 }).pending, 1);
  // Scrolling down pulls buffered older notes (n3, n2), never the live arrival.
  const pulled = gate.more("home", withArrival, 2);
  assert.deepEqual(pulled.map((n) => n.id), ["n3", "n2"]);
  const after = gate.update("home", withArrival, { limit: 4 });
  assert.deepEqual(ids(after), ["n5", "n4", "n3", "n2"]);
  // Floor stayed at the initial screenful so n1/n0 do not count as "new"; only `live` is pending.
  assert.equal(after.pending, 1);
  // Even if `live` drifts below topLimit on a later re-rank, it stays pending (never flickers 1 -> 0 -> 1).
  const drifted = [...initial, note("n0", nowSec - 60), note("live", nowSec + 5)];
  assert.equal(gate.update("home", drifted, { limit: 2 }).pending, 1);
});
