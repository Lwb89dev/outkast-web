import { BoundedMap } from "../lib/bounded-collections.js";
import { verifyNostrEvent } from "../lib/event-verification.js";

// Prefer the public index when enabled (default); fall back to relay data.
// Relay counts overlap: take their maximum and deduplicate fallback authors.
export const FOLLOWER_COUNT_FRESH_MS = 60 * 60 * 1000;
const MAX_AGE_MS = 30 * 24 * FOLLOWER_COUNT_FRESH_MS;
const CACHE_KEY = "outkast-follower-counts:v2";
// Without NIP-45 COUNT the figure comes from downloading contact lists, about 75 kB each: 1000 of them from every
// relay was hundreds of megabytes for one profile (and purplepag.es refuses more than 500). A partial figure
// ("200+") from two relays is what the page can afford; nostrich shows no figure at all in that case.
const FALLBACK_LIMIT = 200;
const FALLBACK_RELAYS = 2;
const KEY = /^[a-f0-9]{64}$/;
let serial = 0;

export function createFollowerCounts({ pool, getRelays, onChange = () => {},
  storage, now = Date.now, timeoutMs = 4000, getIndexedCount, isIndexEnabled = () => true,
}) {
  const cache = new BoundedMap(400), pending = new Map(), attempts = new BoundedMap(400);
  const relaySet = () => [...new Set(getRelays())].sort();
  let policy;
  function context() {
    const urls = relaySet(), indexed = isIndexEnabled() === true;
    const scope = JSON.stringify([urls, indexed]);
    if (scope !== policy) { policy = scope; attempts.clear(); }
    return { urls, indexed, scope };
  }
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
    const row = cache.get(key), relays = context().scope;
    const hit = valid(row) && row.relays === relays ? row : null;
    return { count: hit?.count ?? null, at: hit?.at ?? null,
      capped: hit?.capped ?? false,
      source: hit?.source ?? "relay",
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
      const { urls, indexed: useIndex, scope } = context(), token = key + scope, state = get(key);
      if (pending.has(token)) return pending.get(token);
      if (!state.stale || !urls.length || pending.size >= 16
        || now() - (attempts.get(token) ?? -Infinity) < 60000) return Promise.resolve(state.count);
      attempts.set(token, now());
      const work = (async () => {
        const indexed = await Promise.resolve().then(() => useIndex && context().scope === scope ? getIndexedCount?.(key) : undefined).catch(() => undefined);
        if (context().scope !== scope) return get(key).count;
        if (Number.isSafeInteger(indexed) && indexed >= 0) {
          if (context().scope === scope) {
            cache.delete(key);
            cache.set(key, { count: indexed, capped: false, source: "index", at: now(), relays: scope });
            persist();
          }
          return get(key).count;
        }
        const answers = await Promise.all(urls.map((url) => countRelay(url, key)));
        const known = answers.filter((n) => n !== undefined);
        // A small COUNT answer must not hide a larger relay that lacks NIP-45.
        let fallbacks = 0;
        const pages = await Promise.all(urls.map(async (url, i) => {
          if (answers[i] > 0 || typeof pool.querySync !== "function" || fallbacks >= FALLBACK_RELAYS) return [];
          fallbacks++;
          try {
            return await pool.querySync([url], { kinds: [3], "#p": [key], limit: FALLBACK_LIMIT });
          } catch { return []; }
        }));
        const latest = new Map();
        for (const page of pages) for (const event of page) {
          if (event.kind !== 3 || event.pubkey === key || !verifyNostrEvent(event)) continue;
          const previous = latest.get(event.pubkey);
          if (!previous || event.created_at > previous.created_at ||
            (event.created_at === previous.created_at && event.id < previous.id)) latest.set(event.pubkey, event);
        }
        const followers = [...latest.values()].filter((e) => e.tags.some((t) => t[0] === "p" && t[1] === key));
        if (followers.length) known.push(followers.length);
        if (known.length && context().scope === scope) {
          cache.delete(key);
          cache.set(key, { count: Math.max(...known), capped: answers.some((n) => n === undefined) || followers.length > 0, source: "relay", at: now(), relays: scope });
          persist();
        }
        return get(key).count;
      })().finally(() => { pending.delete(token); onChange(key); });
      pending.set(token, work);
      onChange(key);
      return work;
    },
  };
}
