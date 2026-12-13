import { BoundedMap } from "../lib/bounded-collections.js";

// Same strategy as nostrich.org: NIP-45 COUNT, max across relays (never sum),
// fresh for one hour, persisted for up to 30 days / 400 profiles. Unlike its
// fallback, we never download kind-3 lists just to count them.
export const FOLLOWER_COUNT_FRESH_MS = 60 * 60 * 1000;
const MAX_AGE_MS = 30 * 24 * FOLLOWER_COUNT_FRESH_MS;
const CACHE_KEY = "outkast-follower-counts:v1";
const KEY = /^[a-f0-9]{64}$/;
let serial = 0;

export function createFollowerCounts({ pool, getRelays, onChange = () => {},
  storage, now = Date.now, timeoutMs = 4000,
}) {
  const cache = new BoundedMap(400), pending = new Map(), attempts = new BoundedMap(400);
  const relaySet = () => [...new Set(getRelays())].sort();
  const signature = (urls) => JSON.stringify(urls);
  const valid = (row) => row && Number.isSafeInteger(row.count) && row.count >= 0
    && Number.isFinite(row.at) && row.at <= now() && now() - row.at <= MAX_AGE_MS
    && typeof row.relays === "string";
  try {
    storage ??= globalThis.localStorage;
    const saved = JSON.parse(storage?.getItem(CACHE_KEY) || "[]");
    if (Array.isArray(saved))
      for (const [key, row] of saved.slice(-400))
        if (KEY.test(key) && valid(row)) cache.set(key, row);
  } catch {}
  function persist() {
    try { storage?.setItem(CACHE_KEY, JSON.stringify([...cache].filter(([, row]) => valid(row)))); } catch {}
  }
  function get(key) {
    const row = cache.get(key), relays = signature(relaySet());
    const hit = valid(row) && row.relays === relays ? row : null;
    return { count: hit?.count ?? null, at: hit?.at ?? null,
      stale: !hit || now() - hit.at >= FOLLOWER_COUNT_FRESH_MS,
      loading: pending.has(key + relays) };
  }
  async function countRelay(url, key) {
    let relay, timer, expired = false;
    const id = `outkast-followers:${++serial}`;
    const deadline = new Promise((resolve) => {
      timer = setTimeout(() => { expired = true; resolve(undefined); }, timeoutMs);
    });
    const work = (async () => {
      relay = await pool.ensureRelay(url, { connectionTimeout: timeoutMs });
      if (expired || typeof relay.count !== "function") return undefined;
      return relay.count([{ kinds: [3], "#p": [key] }], { id });
    })().catch(() => undefined);
    try {
      const count = await Promise.race([work, deadline]);
      return Number.isSafeInteger(count) && count >= 0 ? count : undefined;
    } finally {
      clearTimeout(timer);
      // nostr-tools 2.x leaves silent COUNT requests pending indefinitely. Release
      // just this request; closing the shared relay would interrupt other pages.
      const request = relay?.openCountRequests?.get(id);
      if (request) {
        relay.openCountRequests.delete(id);
        request.reject(new Error("COUNT timeout"));
        void relay.send(JSON.stringify(["CLOSE", id])).catch(() => {});
      }
    }
  }
  return {
    get,
    request(key) {
      if (!KEY.test(key)) return Promise.resolve(null);
      const urls = relaySet(), token = key + signature(urls), state = get(key);
      if (pending.has(token)) return pending.get(token);
      if (!state.stale || !urls.length || pending.size >= 16
        || now() - (attempts.get(token) ?? -Infinity) < 60000) return Promise.resolve(state.count);
      attempts.set(token, now());
      const work = Promise.all(urls.map((url) => countRelay(url, key))).then((answers) => {
        const known = answers.filter((n) => n !== undefined);
        if (known.length && signature(relaySet()) === signature(urls)) {
          cache.delete(key);
          cache.set(key, { count: Math.max(...known), at: now(), relays: signature(urls) });
          persist();
        }
        return get(key).count;
      }).finally(() => { pending.delete(token); onChange(key); });
      pending.set(token, work);
      onChange(key);
      return work;
    },
  };
}
