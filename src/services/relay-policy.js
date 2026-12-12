import { secureRelay } from "./relay-directory.js";
import { localRelayUrl, isLocalRelay, bulkRelays, BULK_RELAYS } from "../lib/safe-url.js";
export { isLocalRelay, bulkRelays, BULK_RELAYS };
import { BoundedMap, BoundedSet } from "../lib/bounded-collections.js";
export const DEFAULT_RELAYS = [
  "wss://relay.damus.io",
  "wss://nos.lol",
  "wss://relay.primal.net",
];
// Not a product limit: a sanity ceiling so a corrupted or hostile list cannot open hundreds of sockets.
export const MAX_RELAYS = 32;
// `local` is the person's own allow-list of loopback relays (added by hand in Relay settings). A `ws://`
// URL is only ever accepted if it is on that list AND is loopback: a relay named in somebody else's
// event can never get through, because it is not on the list.
export const relaySelection = (values, { local = [] } = {}) => {
  const allowed = new Set((local || []).map(localRelayUrl).filter(Boolean));
  return [
    ...new Set(
      (Array.isArray(values) ? values : [])
        .map((u) => secureRelay(u) || (allowed.has(localRelayUrl(u)) ? localRelayUrl(u) : null))
        .filter(Boolean)
        .map((u) => u.replace(/\/$/, "")),
    ),
  ].slice(0, MAX_RELAYS);
};
export function boundedPool(raw, initial, { getLocal = () => [] } = {}) {
  if (raw.seenOn instanceof Map) raw.seenOn = new BoundedMap(10000);
  const pick = (values) => relaySelection(values, { local: getLocal() });
  let selected = pick(initial);
  const records = new Set();
  const choose = (urls) => {
    const requested = pick(urls);
    const allowed = requested.filter((u) => selected.includes(u));
    return allowed.length ? allowed : [...selected];
  };
  function subscribe(urls, filter, options = {}) {
    if (records.size >= 192)
      throw new Error("Troppe richieste relay contemporanee.");
    const record = { urls, filter, options, inner: null, closed: false };
    const seen = new BoundedSet(4000);
    let count = 0,
      rotation;
    const handlers = {
      ...options,
      alreadyHaveEvent: (id) =>
        seen.has(id) || !!options.alreadyHaveEvent?.(id),
      onevent(event) {
        seen.add(event.id);
        options.onevent?.(event);
        // nostr-tools keeps an internal Set for the lifetime of a subscription.
        // Rotate a long-running stream so that Set cannot grow indefinitely.
        if (++count >= 4000 && !rotation && !record.closed)
          rotation = setTimeout(() => {
            rotation = null;
            record.inner?.close();
            start();
          }, 0);
      },
    };
    record.handlers = handlers;
    const start = () => {
      if (record.closed) return;
      count = 0;
      record.inner = raw.subscribeMany(
        choose(record.urls),
        record.filter,
        handlers,
      );
    };
    records.add(record);
    start();
    const subscription = {
      close() {
        record.closed = true;
        clearTimeout(rotation);
        record.inner?.close();
        records.delete(record);
      },
    };
    record.close = subscription.close;
    return subscription;
  }
  return new Proxy(raw, {
    get(target, key) {
      if (key === "destroy")
        return () => {
          for (const record of [...records]) record.close();
          raw.destroy();
        };
      if (key === "selectedRelays") return () => [...selected];
      if (key === "selectRelays")
        return (values) => {
          const next = pick(values);
          if (!next.length) throw new Error("Scegli almeno un relay.");
          const old = selected;
          selected = next;
          for (const r of records) r.inner?.close();
          raw.close?.(old.filter((u) => !next.includes(u)));
          for (const r of records)
            if (!r.closed)
              r.inner = raw.subscribeMany(choose(r.urls), r.filter, r.handlers);
        };
      if (key === "subscribeMany") return subscribe;
      if (key === "subscribeMap")
        return (requests, options) => {
          const grouped = new Map();
          for (const r of requests) {
            const signature = JSON.stringify(r.filter);
            if (!grouped.has(signature))
              grouped.set(signature, { filter: r.filter, urls: [] });
            grouped.get(signature).urls.push(r.url);
          }
          const subs = [...grouped.values()].map((r) =>
            subscribe(r.urls, r.filter, options),
          );
          return {
            close() {
              subs.forEach((s) => s.close());
            },
          };
        };
      if (key === "querySync")
        return (urls, filter) =>
          new Promise((resolve) => {
            const events = new Map();
            let chars = 0;
            let sub,
              ended = false;
            const finish = () => {
              if (ended) return;
              ended = true;
              clearTimeout(timer);
              sub?.close();
              resolve([...events.values()]);
            };
            const timer = setTimeout(finish, 6500);
            timer.unref?.();
            sub = subscribe(urls, filter, {
              onevent: (e) => {
                if (events.has(e.id)) return;
                const size = JSON.stringify(e).length;
                if (chars + size > 8 * 1024 * 1024 || events.size >= 10000)
                  return finish();
                chars += size;
                events.set(e.id, e);
              },
              oneose: finish,
            });
            if (ended) sub.close();
          });
      if (key === "publish")
        return (urls, ...args) => {
          const allowed = pick(urls).filter((url) =>
            selected.includes(url),
          );
          return allowed.length
            ? raw.publish(allowed, ...args)
            : [Promise.reject(new Error("Relay non selezionato."))];
        };
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
    set(target, key, value) {
      return Reflect.set(target, key, value);
    },
  });
}
