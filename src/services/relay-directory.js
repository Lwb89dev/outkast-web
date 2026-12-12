import { publicNetworkUrl, bulkRelays } from "../lib/safe-url.js";
// A published relay list is read back whole; this only guards against absurd lists.
const MAX_LIST = 32;
export function secureRelay(value) {
  try {
    const u = new URL(value);
    if (!publicNetworkUrl(u.href, ["wss:"]) || u.hash) return null;
    return u.href;
  } catch {
    return null;
  }
}
export function parseRelayList(event) {
  const read = new Set(),
    write = new Set();
  for (const t of event?.tags || []) {
    if (t[0] !== "r") continue;
    const url = secureRelay(t[1]);
    if (!url) continue;
    if (!t[2] || t[2] === "read") read.add(url);
    if (!t[2] || t[2] === "write") write.add(url);
  }
  return { read: [...read].slice(0, MAX_LIST), write: [...write].slice(0, MAX_LIST), event };
}
export function createRelayDirectory({
  pool,
  getRelays,
  configuredOnly = false,
}) {
  const entries = new Map();
  function relaysFor(key, mode) {
    if (configuredOnly) return getRelays();
    const list = entries.get(key)?.[mode];
    return list?.length ? list : getRelays();
  }
  return {
    entries,
    relaysFor,
    async load(keys) {
      const missing = [...new Set(keys)].filter(
        (k) =>
          /^[a-f0-9]{64}$/.test(k) &&
          (!entries.has(k) || entries.get(k).loaded < Date.now() - 300000),
      );
      for (let i = 0; i < missing.length; i += 50) {
        const chunk = missing.slice(i, i + 50);
        const events = await pool.querySync(getRelays(), {
          kinds: [10002],
          authors: chunk,
          limit: chunk.length,
        });
        for (const key of chunk) {
          const event = events
            .filter((e) => e.pubkey === key)
            .sort((a, b) => b.created_at - a.created_at)[0];
          entries.set(key, { ...parseRelayList(event), loaded: Date.now() });
        }
      }
    },
    async destinations(event) {
      if (configuredOnly) return [...getRelays()];
      const people = event.tags
        .filter((t) => t[0] === "p" && /^[a-f0-9]{64}$/.test(t[1]))
        .slice(0, 16)
        .map((t) => t[1]);
      await this.load([event.pubkey, ...people]);
      return [
        ...new Set([
          ...relaysFor(event.pubkey, "write"),
          ...people.flatMap((p) => relaysFor(p, "read")),
        ]),
      ];
    },
    async followingRequests(authors) {
      if (configuredOnly)
        return bulkRelays(getRelays())
          .flatMap((url) => {
            const requests = [];
            for (let i = 0; i < authors.length; i += 200)
              requests.push({
                url,
                filter: {
                  kinds: [1,1068],
                  authors: authors.slice(i, i + 200),
                  limit: 100,
                },
              });
            return requests;
          });
      await this.load(authors);
      const groups = new Map();
      for (const key of authors)
        for (const url of relaysFor(key, "write")) {
          if (!groups.has(url)) groups.set(url, []);
          groups.get(url).push(key);
        }
      return [...groups]
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 20)
        .map(([url, keys]) => ({
          url,
          filter: { kinds: [1,1068], authors: keys, limit: 100 },
        }));
    },
  };
}
