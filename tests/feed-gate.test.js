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
