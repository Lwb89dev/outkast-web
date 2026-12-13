import { test } from "node:test";
import assert from "node:assert/strict";
import { createOrbitPulse } from "../src/services/orbit-pulse.js";

const id = (n) => n.toString(16).padStart(64, "0");
const NOW = 1_800_000_000;
const note = (n, author, age = 600, tags = []) => ({ id: id(n), kind: 1, pubkey: id(1000 + author), created_at: NOW - age, tags, content: "n" + n });
const react = (n, author, target, kind = 7) => ({ id: id(n), kind, pubkey: id(2000 + author), created_at: NOW - 60, tags: [["e", target]], content: "+" });

function fakePool(events) {
  const calls = [];
  return {
    calls,
    async querySync(relays, filter) {
      calls.push(filter);
      return events.filter(
        (e) =>
          filter.kinds.includes(e.kind) &&
          (!filter.authors || filter.authors.includes(e.pubkey)) &&
          (!filter["#e"] || e.tags.some((t) => t[0] === "e" && filter["#e"].includes(t[1]))) &&
          (!filter["#q"] || e.tags.some((t) => t[0] === "q" && filter["#q"].includes(t[1]))) &&
          e.created_at >= filter.since,
      );
    },
  };
}

test("reads the web's notes first, then the reactions to exactly those notes", async () => {
  const n1 = note(1, 1), n2 = note(2, 2), stale = note(3, 1, 30 * 3600);
  const events = [n1, n2, stale, react(10, 5, n1.id), react(11, 6, n1.id, 6), react(12, 7, id(999))];
  const pool = fakePool(events);
  const pulse = createOrbitPulse({ pool, getRelays: () => ["wss://r.example"], getAuthors: () => [n1.pubkey, n2.pubkey], now: () => NOW });
  await pulse.start();
  assert.deepEqual([...pulse.notes()].map((n) => n.id).sort(), [n1.id, n2.id].sort(), "older than 24h is not read");
  const reactionQueries = pool.calls.filter((f) => f["#e"]);
  assert.equal(reactionQueries.length, 1);
  assert.deepEqual(reactionQueries[0]["#e"].sort(), [n1.id, n2.id].sort());
  assert.deepEqual(pulse.events().filter((e) => e.kind !== 1).map((e) => e.id).sort(), [id(10), id(11)]);
  assert.equal(pulse.loaded, true);
  assert.equal(pulse.loading, false);
});

test("it asks for at most 400 people, in chunks, and never reads without relays or people", async () => {
  const authors = Array.from({ length: 900 }, (_, i) => id(5000 + i));
  const pool = fakePool([]);
  const pulse = createOrbitPulse({ pool, getRelays: () => ["wss://r.example"], getAuthors: () => authors, now: () => NOW });
  await pulse.start();
  const asked = pool.calls.filter((f) => f.authors).flatMap((f) => f.authors);
  assert.equal(asked.length, 400);
  assert.ok(pool.calls.every((f) => !f.authors || f.authors.length <= 80));

  const idle = fakePool([]);
  await createOrbitPulse({ pool: idle, getRelays: () => [], getAuthors: () => authors, now: () => NOW }).start();
  await createOrbitPulse({ pool: idle, getRelays: () => ["wss://r.example"], getAuthors: () => [], now: () => NOW }).start();
  assert.equal(idle.calls.length, 0);
});

test("it does not hammer the relays: a second start soon after is skipped, a forced one is not", async () => {
  const pool = fakePool([note(1, 1)]);
  const pulse = createOrbitPulse({ pool, getRelays: () => ["wss://r.example"], getAuthors: () => [id(1001)], now: () => NOW });
  await pulse.start();
  const first = pool.calls.length;
  await pulse.start();
  assert.equal(pool.calls.length, first);
  await pulse.start({ force: true });
  assert.ok(pool.calls.length > first);
});

test("switching identity drops what was read, even if a read is still in flight", async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const pool = {
    async querySync(relays, filter) {
      await gate;
      return filter.authors ? [note(1, 1)] : [];
    },
  };
  const pulse = createOrbitPulse({ pool, getRelays: () => ["wss://r.example"], getAuthors: () => [id(1001)], now: () => NOW });
  const running = pulse.start();
  pulse.reset();
  release();
  await running;
  assert.deepEqual([...pulse.notes()], []);
  assert.equal(pulse.loading, false);
});

test("a relay that fails does not break the read", async () => {
  const pool = { async querySync() { throw new Error("boom"); } };
  const pulse = createOrbitPulse({ pool, getRelays: () => ["wss://r.example"], getAuthors: () => [id(1001)], now: () => NOW });
  await pulse.start();
  assert.deepEqual([...pulse.notes()], []);
  assert.equal(pulse.loaded, true);
});

test("opening Trending before follows arrive does not cache an empty chart for five minutes", async () => {
  let authors = [];
  const n = note(1, 1), pool = fakePool([n]);
  const pulse = createOrbitPulse({ pool, getRelays: () => ["wss://r.example"], getAuthors: () => authors, now: () => NOW });
  await pulse.start(); assert.equal(pulse.loaded, false);
  authors = [n.pubkey];
  await pulse.start(); assert.equal(pulse.loaded, true);
  assert.deepEqual([...pulse.notes()].map((e) => e.id), [n.id]);
});
