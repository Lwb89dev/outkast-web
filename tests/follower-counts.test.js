import { test } from "node:test";
import assert from "node:assert/strict";
import { createFollowerCounts, FOLLOWER_COUNT_FRESH_MS } from "../src/services/follower-counts.js";
import { createProfileGraph } from "../src/services/social-graph.js";

const key = "a".repeat(64);
function fixture() {
  let time = 1700000000000, urls = ["wss://a.example", "wss://b.example"];
  const saved = new Map(), calls = [];
  const storage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  const pool = {
    async ensureRelay(url) {
      return { async count(filters) { calls.push({ url, filters }); return url.includes("a.example") ? 120 : 150; } };
    },
    subscribeMany() { assert.fail("A count must not download any contact lists"); },
    querySync() { assert.fail("A count must not download any events"); },
  };
  const options = { pool, storage, getRelays: () => urls, now: () => time };
  return { options, calls, saved, advance: (ms) => time += ms, relays: (v) => urls = v };
}

test("COUNT takes the maximum, persists only numbers and deduplicates concurrent requests", async () => {
  const f = fixture(), counts = createFollowerCounts(f.options);
  const first = counts.request(key), second = counts.request(key);
  assert.equal(first, second);
  assert.equal(counts.get(key).loading, true);
  assert.equal(await first, 150);
  assert.equal(counts.get(key).loading, false);
  assert.equal(f.calls.length, 2);
  assert.deepEqual(f.calls[0].filters, [{ kinds: [3], "#p": [key] }]);
  const [[storedKey, row]] = JSON.parse([...f.saved.values()][0]);
  assert.equal(storedKey, key);
  assert.deepEqual(Object.keys(row).sort(), ["at", "count", "relays"]);
});

test("an hour of freshness survives reloads; stale counts paint while revalidating", async () => {
  const f = fixture();
  await createFollowerCounts(f.options).request(key);
  f.advance(FOLLOWER_COUNT_FRESH_MS - 1);
  const restored = createFollowerCounts(f.options);
  assert.equal(restored.get(key).count, 150);
  await restored.request(key);
  assert.equal(f.calls.length, 2);
  f.advance(1);
  assert.equal(restored.get(key).stale, true);
  const refresh = restored.request(key);
  assert.equal(restored.get(key).count, 150);
  await refresh;
  assert.equal(f.calls.length, 4);
});

test("unknown and invalid replies never become zero, failure retains the stale value", async () => {
  const f = fixture(), counts = createFollowerCounts(f.options);
  await counts.request(key);
  f.advance(FOLLOWER_COUNT_FRESH_MS);
  f.options.pool.ensureRelay = async (url) => ({ count: async () => url.includes("a.example") ? -1 : NaN });
  assert.equal(await counts.request(key), 150);
  assert.equal(counts.get(key).stale, true);
  const empty = createFollowerCounts({ ...f.options, storage: undefined });
  assert.equal(await empty.request(key), null);
  f.advance(60000);
  f.options.pool.ensureRelay = async () => ({ count: async () => 0 });
  assert.equal(await empty.request(key), 0);
});

test("relay selection changes invalidate the count; URL order does not", async () => {
  const f = fixture(), counts = createFollowerCounts(f.options);
  await counts.request(key);
  f.relays(["wss://b.example", "wss://a.example"]);
  await counts.request(key);
  assert.equal(f.calls.length, 2);
  f.relays(["wss://a.example"]);
  assert.equal(counts.get(key).count, null);
  assert.equal(await counts.request(key), 120);
});

test("silent COUNT is bounded and removes only its pending request", async () => {
  const requests = new Map(), sent = [];
  requests.set("unrelated", {});
  const relay = {
    openCountRequests: requests,
    count(filters, { id }) { return new Promise((resolve, reject) => requests.set(id, { resolve, reject })); },
    async send(raw) { sent.push(JSON.parse(raw)); },
  };
  const counts = createFollowerCounts({ pool: { ensureRelay: async () => relay },
    getRelays: () => ["wss://silent.example"], timeoutMs: 10 });
  assert.equal(await counts.request(key), null);
  assert.deepEqual([...requests.keys()], ["unrelated"]);
  assert.equal(sent[0][0], "CLOSE");
  assert.equal(counts.get(key).loading, false);
});

test("expired and corrupt caches are ignored and unavailable storage stays usable", async () => {
  const f = fixture();
  await createFollowerCounts(f.options).request(key);
  f.advance(31 * 24 * FOLLOWER_COUNT_FRESH_MS);
  assert.equal(createFollowerCounts(f.options).get(key).count, null);
  const storage = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } };
  const counts = createFollowerCounts({ ...f.options, storage });
  assert.equal(await counts.request(key), 150);
  assert.equal(counts.get(key).count, 150);
});

test("profile header reads only its own following list; followers are fetched on demand", () => {
  const filters = [];
  const graph = createProfileGraph({ pool: { subscribeMany(urls, filter) { filters.push(filter); return { close() {} }; } },
    getRelays: () => ["wss://relay.example"] });
  graph.watch(key, 500, { followers: false });
  assert.deepEqual(filters, [{ kinds: [3], authors: [key], limit: 1 }]);
  graph.watch(key);
  assert.ok(filters.some((f) => f["#p"]?.includes(key)));
  graph.stop();
});
