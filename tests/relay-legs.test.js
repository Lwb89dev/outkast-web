import { test } from "node:test";
import assert from "node:assert/strict";
import {
  boundedPool,
  MAX_PENDING_PER_RELAY,
  MAX_FILTERS_PER_REQ,
  QUERY_GRACE_MS,
  relayLimits,
  resetRelayLimits,
  relayServes,
  retryDelay,
} from "../src/services/relay-policy.js";
import { createDeletionWatcher, createEventStore } from "../src/services/event-store.js";
import { createFollowerCounts } from "../src/services/follower-counts.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A fake nostr-tools pool: every call is one relay leg, answered by hand.
function fakeRaw() {
  const legs = [];
  const leg = (urls, filters, handlers) => {
    const entry = { url: urls[0], urls, filters, handlers, closed: false };
    legs.push(entry);
    return { close() { entry.closed = true; } };
  };
  return {
    legs,
    subscribeMany: (urls, filter, handlers) => leg(urls, [filter], handlers),
    subscribeMap: (requests, handlers) => leg([...new Set(requests.map((r) => r.url))], requests.map((r) => r.filter), handlers),
  };
}

test("each relay gets its own REQ and at most a few waiting for EOSE; the rest queue until a slot frees", () => {
  const raw = fakeRaw();
  const pool = boundedPool(raw, ["wss://queue-a.example", "wss://queue-b.example"]);
  const subs = Array.from({ length: MAX_PENDING_PER_RELAY + 3 }, (_, i) =>
    pool.subscribeMany(["wss://queue-a.example", "wss://queue-b.example"], { kinds: [1], limit: i + 1 }, {}));
  const on = (url) => raw.legs.filter((l) => l.url === url);
  assert.equal(on("wss://queue-a.example").length, MAX_PENDING_PER_RELAY, "the burst stops at the cap");
  assert.ok(raw.legs.every((l) => l.urls.length === 1), "one relay per REQ");
  assert.equal(relayLimits("wss://queue-a.example").pending, MAX_PENDING_PER_RELAY);
  assert.equal(relayLimits("wss://queue-a.example").queued, 3);
  // EOSE frees a slot (the subscription keeps listening) and the next one in line goes out.
  on("wss://queue-a.example")[0].handlers.oneose();
  assert.equal(on("wss://queue-a.example").length, MAX_PENDING_PER_RELAY + 1);
  assert.equal(on("wss://queue-a.example")[0].closed, false, "an EOSE'd stream stays open");
  // Closing a queued subscription takes it out of the line without sending anything.
  subs.at(-1).close();
  assert.equal(relayLimits("wss://queue-a.example").queued, 1);
  subs.forEach((s) => s.close());
  assert.deepEqual(
    [relayLimits("wss://queue-a.example").pending, relayLimits("wss://queue-a.example").open, relayLimits("wss://queue-a.example").queued],
    [0, 0, 0],
  );
});

test("the subscription's EOSE waits for every relay leg, and a refused leg does not hold it up", () => {
  const raw = fakeRaw();
  const pool = boundedPool(raw, ["wss://eose-a.example", "wss://eose-b.example"]);
  const seen = [];
  let eose = 0;
  const sub = pool.subscribeMany(["wss://eose-a.example", "wss://eose-b.example"], { kinds: [1] }, {
    oneose: () => eose++,
    onrelayeose: (url) => seen.push(url),
  });
  raw.legs[0].handlers.oneose();
  assert.equal(eose, 0);
  raw.legs[1].handlers.onclose([{ url: "wss://eose-b.example", reason: "blocked: not allowed" }]);
  assert.equal(eose, 1);
  assert.deepEqual(seen, ["wss://eose-a.example", "wss://eose-b.example"]);
  sub.close();
});

test("a rate-limited relay is paused: live legs wait for it, queries skip it, a final refusal is final", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  resetRelayLimits();
  const raw = fakeRaw();
  const pool = boundedPool(raw, ["wss://retry.example", "wss://other.example"]);
  const live = pool.subscribeMany(["wss://retry.example"], { kinds: [1], "#p": ["a"] }, {});
  raw.legs[0].handlers.onclose([{ url: "wss://retry.example", reason: "ERROR: rate-limited: read bandwidth budget exhausted" }]);
  assert.equal(relayLimits("wss://retry.example").paused, true);
  assert.equal(relayLimits("wss://retry.example").queued, 1, "the live leg waits for the relay");
  // A query meanwhile is answered by the other relay without waiting for the paused one.
  let eose = 0;
  const query = pool.subscribeMany(["wss://retry.example", "wss://other.example"], { kinds: [0] }, { once: true, oneose: () => eose++ });
  raw.legs.at(-1).handlers.oneose();
  assert.equal(eose, 1);
  assert.equal(raw.legs.filter((l) => l.url === "wss://retry.example").length, 1, "nothing sent to the paused relay");
  query.close();
  t.mock.timers.tick(retryDelay(0, () => 1));
  const again = raw.legs.filter((l) => l.url === "wss://retry.example");
  assert.equal(again.length, 2, "asked again after the pause");
  again[1].handlers.oneose();
  again[1].handlers.onclose([{ url: "wss://retry.example", reason: "blocked: kind not accepted" }]);
  t.mock.timers.tick(10 * 60 * 1000);
  assert.equal(raw.legs.filter((l) => l.url === "wss://retry.example").length, 2, "a final refusal is final");
  live.close();
});

test("a relay that says too many subscriptions teaches its limit; the refused leg waits for a free place", () => {
  resetRelayLimits();
  const raw = fakeRaw();
  const pool = boundedPool(raw, ["wss://member.example"]);
  const subs = Array.from({ length: 6 }, (_, i) => pool.subscribeMany(["wss://member.example"], { kinds: [1], limit: i + 1 }, {}));
  raw.legs.forEach((l) => l.handlers.oneose());
  raw.legs[5].handlers.onclose([{ url: "wss://member.example", reason: "rate-limited: too many subscriptions for a non-member" }]);
  assert.equal(relayLimits("wss://member.example").maxOpen, 5);
  assert.equal(relayLimits("wss://member.example").paused, false);
  assert.equal(relayLimits("wss://member.example").queued, 1, "waiting, not resent at once");
  const more = pool.subscribeMany(["wss://member.example"], { kinds: [7] }, {});
  assert.equal(raw.legs.length, 6, "nothing past the learned limit goes out");
  subs[0].close();
  assert.equal(raw.legs.length, 7, "a free place goes to the refused leg first");
  assert.deepEqual(raw.legs[6].filters, [{ kinds: [1], limit: 6 }]);
  subs.forEach((s) => s.close());
  more.close();
});

test("an unreachable relay is paused and does not hold up the answer", () => {
  resetRelayLimits();
  const raw = fakeRaw();
  const pool = boundedPool(raw, ["wss://down.example", "wss://up.example"]);
  let eose = 0;
  const sub = pool.subscribeMany(["wss://down.example", "wss://up.example"], { kinds: [1] }, { oneose: () => eose++ });
  raw.legs.find((l) => l.url === "wss://down.example").handlers.onclose([{ url: "wss://down.example", reason: "connection timed out" }]);
  raw.legs.find((l) => l.url === "wss://up.example").handlers.oneose();
  assert.equal(eose, 1);
  assert.equal(relayLimits("wss://down.example").paused, true);
  sub.close();
  resetRelayLimits();
});

test("back-off has a fixed half and a random half, doubling each try", () => {
  assert.equal(retryDelay(0, () => 0), 2500);
  assert.equal(retryDelay(0, () => 1), 5000);
  assert.equal(retryDelay(2, () => 0), 10000);
});

test("indexer relays are asked only for profiles, contact lists and replaceable lists", () => {
  assert.equal(relayServes("wss://purplepag.es", [{ kinds: [0], authors: ["a"] }]), true);
  assert.equal(relayServes("wss://purplepag.es", [{ kinds: [3, 10002] }]), true);
  assert.equal(relayServes("wss://purplepag.es", [{ kinds: [1], "#p": ["a"] }]), false);
  assert.equal(relayServes("wss://purplepag.es", [{ ids: ["x"] }]), false, "no kinds: purplepag.es refuses it");
  assert.equal(relayServes("wss://relay.example", [{ kinds: [1] }]), true);
  const raw = fakeRaw();
  const pool = boundedPool(raw, ["wss://purplepag.es", "wss://notes.example"]);
  const notes = pool.subscribeMany(["wss://purplepag.es", "wss://notes.example"], { kinds: [1], limit: 5 }, {});
  assert.deepEqual(raw.legs.map((l) => l.url), ["wss://notes.example"]);
  const profiles = pool.subscribeMany(["wss://purplepag.es", "wss://notes.example"], { kinds: [0], authors: ["a"] }, {});
  assert.deepEqual(raw.legs.slice(1).map((l) => l.url), ["wss://purplepag.es", "wss://notes.example"]);
  notes.close();
  profiles.close();
  // Only indexers selected: they are still asked rather than nothing at all.
  const only = boundedPool(raw, ["wss://purplepag.es"]);
  const sub = only.subscribeMany(["wss://purplepag.es"], { kinds: [1] }, {});
  assert.equal(raw.legs.at(-1).url, "wss://purplepag.es");
  sub.close();
});

test("subscribeMap sends one REQ per relay with all of its filters, ten at most", () => {
  const raw = fakeRaw();
  const pool = boundedPool(raw, ["wss://map-a.example", "wss://map-b.example"]);
  const blocks = Array.from({ length: 12 }, (_, i) => ({ kinds: [1], authors: ["k" + i], limit: 100 }));
  const requests = ["wss://map-a.example", "wss://map-b.example"].flatMap((url) => blocks.map((filter) => ({ url, filter })));
  const sub = pool.subscribeMap(requests, {});
  assert.equal(raw.legs.length, 4, "two REQs per relay: ten filters and two");
  for (const url of ["wss://map-a.example", "wss://map-b.example"]) {
    const sizes = raw.legs.filter((l) => l.url === url).map((l) => l.filters.length).sort((a, b) => b - a);
    assert.deepEqual(sizes, [MAX_FILTERS_PER_REQ, 2]);
  }
  sub.close();
});

test("a query answers shortly after the stream goes quiet once one relay finished, not at the slowest relay", async () => {
  const raw = fakeRaw();
  const pool = boundedPool(raw, ["wss://fast.example", "wss://slow.example"]);
  const started = Date.now();
  const answer = pool.querySync(["wss://fast.example", "wss://slow.example"], { kinds: [0], authors: ["a"] });
  raw.legs[0].handlers.onevent({ id: "x", kind: 0 });
  raw.legs[0].handlers.oneose();
  const events = await answer;
  const took = Date.now() - started;
  assert.deepEqual(events.map((e) => e.id), ["x"]);
  assert.ok(took >= QUERY_GRACE_MS - 50 && took < 6000, `answered after ${took} ms`);
  assert.equal(raw.legs[1].closed, true, "the slow relay's leg is closed");
});

test("deletions are checked once per id, in requests that close at EOSE", async () => {
  const store = createEventStore();
  const asked = [];
  const pool = {
    subscribeMany(urls, filter, handlers) {
      const entry = { filter, closed: false };
      asked.push(entry);
      queueMicrotask(() => handlers.oneose());
      return { close() { entry.closed = true; } };
    },
  };
  const watcher = createDeletionWatcher({ pool, getRelays: () => ["wss://relay.example"], store });
  const event = (i) => ({ id: String(i).padStart(64, "0"), pubkey: "p".repeat(64), kind: 1, created_at: 1000 + i, tags: [], content: "", sig: "" });
  for (let i = 0; i < 3; i++) store.events.set(event(i).id, event(i));
  watcher.refresh();
  await wait(5);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].filter["#e"].length, 3);
  assert.equal(asked[0].closed, true, "no live REQ is left open");
  store.events.set(event(9).id, event(9));
  watcher.refresh();
  await wait(5);
  assert.deepEqual(asked[1].filter["#e"], [event(9).id], "only what was not asked before");
  watcher.refresh();
  assert.equal(asked.length, 2, "nothing new, nothing sent");
  watcher.close();
});

test("without COUNT, followers come from at most two relays' contact lists", async () => {
  const key = "a".repeat(64);
  const queried = [];
  const counts = createFollowerCounts({
    pool: {
      ensureRelay: async () => ({ count: async () => undefined }),
      querySync: async (urls) => (queried.push(urls[0]), []),
    },
    storage: { getItem: () => null, setItem() {} },
    getRelays: () => ["wss://a.example", "wss://b.example", "wss://c.example", "wss://d.example"],
  });
  await counts.request(key);
  assert.equal(queried.length, 2);
});

test("queries skip a relay full of live subscriptions; while legs wait the learned limit is probed again", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  resetRelayLimits();
  const raw = fakeRaw();
  const pool = boundedPool(raw, ["wss://full.example", "wss://spare.example"]);
  const live = Array.from({ length: 4 }, (_, i) => pool.subscribeMany(["wss://full.example"], { kinds: [1], limit: i + 1 }, {}));
  raw.legs.forEach((l) => l.handlers.oneose());
  raw.legs[3].handlers.onclose([{ url: "wss://full.example", reason: "rate-limited: too many subscriptions" }]);
  assert.equal(relayLimits("wss://full.example").maxOpen, 3);
  let eose = 0;
  const query = pool.subscribeMany(["wss://full.example", "wss://spare.example"], { kinds: [0] }, { once: true, oneose: () => eose++ });
  raw.legs.at(-1).handlers.oneose();
  assert.equal(eose, 1, "answered by the spare relay alone");
  query.close();
  assert.equal(relayLimits("wss://full.example").queued, 1, "the refused leg waits");
  const before = raw.legs.length;
  t.mock.timers.tick(30000);
  assert.equal(relayLimits("wss://full.example").maxOpen, 4, "probed one higher while legs wait");
  assert.deepEqual(raw.legs.at(-1).filters, [{ kinds: [1], limit: 4 }]);
  assert.equal(raw.legs.length, before + 1);
  live.forEach((s) => s.close());
  resetRelayLimits();
});

test("on a relay full of live subscriptions, a priority leg takes the place of an ordinary one, which waits", () => {
  resetRelayLimits();
  const raw = fakeRaw();
  const pool = boundedPool(raw, ["wss://crowded.example"]);
  const got = [];
  const feeds = Array.from({ length: 4 }, (_, i) => pool.subscribeMany(["wss://crowded.example"], { kinds: [1], limit: i + 1 }, { onevent: (e) => got.push(e.id) }));
  raw.legs.forEach((l) => l.handlers.oneose());
  raw.legs[3].handlers.onclose([{ url: "wss://crowded.example", reason: "rate-limited: too many subscriptions" }]);
  assert.equal(relayLimits("wss://crowded.example").maxOpen, 3);
  const notifications = pool.subscribeMany(["wss://crowded.example"], { kinds: [1], "#p": ["me"] }, { priority: true });
  assert.deepEqual(raw.legs.at(-1).filters, [{ kinds: [1], "#p": ["me"] }], "the priority leg is on the wire");
  assert.equal(raw.legs[2].closed, true, "the newest ordinary leg stepped aside");
  assert.equal(relayLimits("wss://crowded.example").open, 3);
  raw.legs[2].handlers.onevent({ id: "late" });
  raw.legs[2].handlers.onclose([{ url: "wss://crowded.example", reason: "closed by caller" }]);
  assert.equal(got.includes("late"), false, "the old stream is silent");
  assert.equal(relayLimits("wss://crowded.example").paused, false, "stepping aside is not a refusal");
  // In line: the leg refused earlier, then the one that stepped aside.
  feeds[0].close();
  assert.deepEqual(raw.legs.at(-1).filters, [{ kinds: [1], limit: 4 }]);
  feeds[1].close();
  assert.deepEqual(raw.legs.at(-1).filters, [{ kinds: [1], limit: 3 }], "the evicted leg returns when a place frees");
  feeds.forEach((s) => s.close());
  notifications.close();
  resetRelayLimits();
});

test("open subscriptions are counted in filters; a wide priority REQ is not overtaken and gets in once short requests end", () => {
  resetRelayLimits();
  const raw = fakeRaw();
  const pool = boundedPool(raw, ["wss://filters.example"]);
  const small = Array.from({ length: 5 }, (_, i) => pool.subscribeMany(["wss://filters.example"], { kinds: [1], limit: i + 1 }, {}));
  raw.legs.forEach((l) => l.handlers.oneose());
  // A one-shot lookup is still waiting for its answer: it cannot be moved aside.
  const lookup = pool.subscribeMany(["wss://filters.example"], { kinds: [0], authors: ["a"] }, { once: true });
  raw.legs[4].handlers.onclose([{ url: "wss://filters.example", reason: "rate-limited: too many subscriptions for a non-member" }]);
  assert.equal(relayLimits("wss://filters.example").maxOpen, 5);
  const wide = Array.from({ length: 6 }, (_, i) => ({ kinds: [i + 1], "#p": ["me"] }));
  const notifications = pool.subscribeMany(["wss://filters.example"], wide, { priority: true });
  assert.equal(raw.legs.slice(0, 4).every((l) => l.closed), true, "every ordinary live leg stepped aside");
  assert.equal(raw.legs[5].closed, false, "the lookup stays");
  assert.equal(raw.legs.some((l) => l.filters.length === 6), false, "six filters do not fit beside the lookup yet");
  // Nothing passes the waiting priority leg, not even an ordinary one-filter request.
  const later = pool.subscribeMany(["wss://filters.example"], { kinds: [9] }, {});
  assert.equal(raw.legs.some((l) => l.filters[0]?.kinds?.[0] === 9), false);
  lookup.close();
  assert.equal(raw.legs.at(-1).filters.length, 6, "the relay is free: the notification REQ goes out whole");
  small.forEach((s) => s.close());
  notifications.close();
  later.close();
  resetRelayLimits();
});
