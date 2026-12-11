import { remoteJson } from "../lib/remote-json.js";
import { secureRelay } from "./relay-directory.js";
export function nip05Address(value) {
  if (typeof value !== "string")
    throw new Error("Identificativo NIP-05 non valido.");
  const match = /^([a-z0-9._-]+)@([^\s\/:?#@]+)$/.exec(value);
  if (!match) throw new Error("Usa un identificativo nome@dominio valido.");
  const url = new URL("https://" + match[2] + "/.well-known/nostr.json");
  if (url.username || url.password) throw new Error("Dominio non valido.");
  url.searchParams.set("name", match[1]);
  return { name: match[1], identifier: match[1] + "@" + url.hostname, url };
}
export function createProfileDiscovery({ pool, getRelays, fetchImpl = fetch }) {
  const cache = new Map();
  return {
    async resolve(value) {
      const parsed = nip05Address(value),
        cached = cache.get(parsed.identifier);
      if (cached && cached.expires > Date.now()) return cached.result;
      const data = await remoteJson(parsed.url, { fetchImpl }),
        pubkey = data.names?.[parsed.name];
      if (!/^[a-f0-9]{64}$/.test(pubkey || ""))
        throw new Error("Identificativo NIP-05 non trovato.");
      const relays = (
        Array.isArray(data.relays?.[pubkey]) ? data.relays[pubkey] : []
      )
        .map(secureRelay)
        .filter(Boolean)
        .slice(0, 4);
      const result = { pubkey, relays, identifier: parsed.identifier };
      if (cache.size >= 256) cache.delete(cache.keys().next().value);
      cache.set(parsed.identifier, { expires: Date.now() + 300000, result });
      return result;
    },
    async verify(value, pubkey) {
      try {
        return (await this.resolve(value)).pubkey === pubkey;
      } catch {
        return false;
      }
    },
    async searchPeople(query) {
      const events = await pool.querySync(getRelays(), {
        kinds: [0],
        search: query,
        limit: 100,
      });
      const latest = new Map();
      for (const e of events) {
        if (
          !latest.has(e.pubkey) ||
          e.created_at > latest.get(e.pubkey).created_at
        )
          latest.set(e.pubkey, e);
      }
      return [...latest.values()].flatMap((e) => {
        try {
          const profile = JSON.parse(e.content);
          if (
            [profile.name, profile.display_name, profile.nip05].some(
              (s) =>
                typeof s === "string" &&
                s.toLowerCase().includes(query.toLowerCase()),
            )
          )
            return [{ pubkey: e.pubkey, profile }];
        } catch {}
        return [];
      });
    },
  };
}
