import { test } from "node:test";
import assert from "node:assert/strict";
import { finalizeEvent, generateSecretKey } from "nostr-tools";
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
  assert.deepEqual(Object.keys(row).sort(), ["at", "capped", "count", "relays", "source"]);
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

test("a small COUNT does not hide unsupported relays; fallback authors overlap and cache as a partial count", async () => {
  const f = fixture(), a = generateSecretKey(), b = generateSecretKey(), c = generateSecretKey();
  const contact = (secret, at = 100, follows = true) => finalizeEvent({ kind: 3, created_at: at,
    tags: follows ? [["p", key]] : [], content: "" }, secret);
  const first = contact(a), second = contact(b), removed = contact(c);
  f.relays(["wss://a.example", "wss://b.example", "wss://c.example"]);
  f.options.pool.ensureRelay = async (url) => ({ count: async () => url.includes("a.example") ? 1 : undefined });
  const queries = [];
  f.options.pool.querySync = async (urls, filter) => {
    queries.push({ urls, filter });
    return urls[0].includes("b.example") ? [first, second, removed] : [first, contact(c, 101, false), { ...contact(generateSecretKey()), sig: "0".repeat(128) }];
  };
  const counts = createFollowerCounts(f.options);
  assert.equal(await counts.request(key), 2);
  assert.equal(counts.get(key).capped, true);
  assert.equal(queries.length, 2);
  assert.deepEqual(queries[0].filter, { kinds: [3], "#p": [key], limit: 1000 });
  const restored = createFollowerCounts(f.options);
  assert.equal(restored.get(key).count, 2);
  assert.equal(restored.get(key).capped, true);
});

test("a relay returning COUNT zero still gets a contact-list fallback", async () => {
  const f = fixture();
  f.relays(["wss://a.example"]);
  f.options.pool.ensureRelay = async () => ({ count: async () => 0 });
  f.options.pool.querySync = async () => [finalizeEvent({ kind: 3, created_at: 100, tags: [["p", key]], content: "" }, generateSecretKey())];
  const counts = createFollowerCounts(f.options);
  assert.equal(await counts.request(key), 1);
});

test("the public index supplies the follower figure before any relay counts, with scoped cache and zero support", async () => {
  const f = fixture();
  let requests = 0;
  f.options.getIndexedCount = async (profile) => { assert.equal(profile, key); requests++; return 1726; };
  f.options.isIndexEnabled = () => true;
  const counts = createFollowerCounts(f.options);
  assert.equal(await counts.request(key), 1726);
  assert.equal(counts.get(key).source, "index");
  assert.equal(counts.get(key).capped, false);
  assert.equal(f.calls.length, 0);
  await createFollowerCounts(f.options).request(key);
  assert.equal(requests, 1);
  f.advance(FOLLOWER_COUNT_FRESH_MS);
  f.options.getIndexedCount = async () => 0;
  const refreshed = createFollowerCounts(f.options);
  assert.equal(await refreshed.request(key), 0);
  assert.equal(refreshed.get(key).source, "index");
});

test("unavailable, malformed or throwing index responses fall back to the selected relays", async () => {
  for (const getIndexedCount of [async () => undefined, async () => -1, async () => "1726", () => { throw new Error("offline"); }]) {
    const f = fixture(), counts = createFollowerCounts({ ...f.options, getIndexedCount, isIndexEnabled: () => true });
    assert.equal(await counts.request(key), 150);
    assert.equal(counts.get(key).source, "relay");
    assert.equal(f.calls.length, 2);
  }
});

test("the index is off by default and changing consent invalidates cached figures immediately", async () => {
  const f = fixture();
  let enabled = false, calls = 0;
  const getIndexedCount = async () => { calls++; return 1726; };
  assert.equal(await createFollowerCounts({ ...f.options, getIndexedCount }).request(key), 150);
  assert.equal(calls, 0);
  const options = { ...f.options, getIndexedCount, isIndexEnabled: () => enabled };
  const counts = createFollowerCounts(options);
  enabled = true;
  assert.equal(counts.get(key).count, null);
  assert.equal(await counts.request(key), 1726);
  enabled = false;
  assert.equal(counts.get(key).count, null);
  assert.equal(createFollowerCounts(options).get(key).count, null);
  assert.equal(await counts.request(key), 150);
  enabled = true;
  assert.equal(await counts.request(key), 1726);
  assert.equal(calls, 2);
});

test("turning the index off ignores an in-flight response and coalesces relay requests", async () => {
  const f = fixture();
  let enabled = true, release, started;
  const entered = new Promise((resolve) => { started = resolve; });
  const counts = createFollowerCounts({ ...f.options, isIndexEnabled: () => enabled,
    getIndexedCount: () => { started(); return new Promise((resolve) => { release = resolve; }); },
  });
  const old = counts.request(key);
  await entered;
  enabled = false;
  const first = counts.request(key), second = counts.request(key);
  assert.equal(first, second);
  assert.equal(await first, 150);
  release(1726);
  await old;
  assert.equal(counts.get(key).count, 150);
  assert.equal(counts.get(key).source, "relay");
});
