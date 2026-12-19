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
export function boundedPool(raw, initial, { getLocal = () => [], configuredOnly = true } = {}) {
  if (raw.seenOn instanceof Map) raw.seenOn = new BoundedMap(10000);
  const pick = (values) => relaySelection(values, { local: getLocal() });
  let selected = pick(initial);
  const records = new Set();
  const choose = (urls) => {
    const requested = pick(urls);
    if (!configuredOnly) return requested;
    const allowed = requested.filter((u) => selected.includes(u));
    return allowed.length ? allowed : [...selected];
  };
  function subscribe(urls, filter, options = {}) {
    if (records.size >= 192)
      throw new Error("Troppe richieste relay contemporanee.");
    const record = { urls, filter, inner: null, previous: null, closed: false };
    const seen = new BoundedSet(4000);
    let count = 0, ready = false, version = 0,
      rotation;
    const scheduleRotation = () => {
      // Finish the initial history first. Replaying it at each rotation can
      // overflow the recent-id window and keep restarting an idle page forever.
      if (count < 4000 || !ready || rotation || record.closed) return;
      rotation = setTimeout(() => {
        rotation = null;
        start(true);
      }, 0);
    };
    const start = (liveOnly = false) => {
      if (record.closed) return;
      const token = ++version;
      count = 0;
      ready = false;
      record.previous = record.inner;
      // A list of filters goes out as one REQ per relay (each filter keeps its own limit), not one REQ per filter.
      const many = Array.isArray(record.filter);
      const nextFilter = liveOnly
        ? many ? record.filter.map((f) => ({ ...f, limit: 0 })) : { ...record.filter, limit: 0 }
        : record.filter;
      let inner;
      const handlers = {
        ...options,
        alreadyHaveEvent: (id) => seen.has(id) || !!options.alreadyHaveEvent?.(id),
        onevent(event) {
          if (record.closed || (token !== version && record.previous !== inner) || seen.has(event.id)) return;
          seen.add(event.id);
          options.onevent?.(event);
          if (token === version) { count++; scheduleRotation(); }
        },
        oneose() {
          if (record.closed || token !== version) return;
          ready = true;
          // The live-only request is already on the wire. Retain the normal
          // history limit in nostr-tools' filter for a later socket reconnect.
          if (liveOnly) {
            const pairs = many ? nextFilter.map((f, i) => [f, record.filter[i]]) : [[nextFilter, record.filter]];
            for (const [sent, original] of pairs) {
              if (original.limit === undefined) delete sent.limit;
              else sent.limit = original.limit;
            }
          }
          // Keep the old stream until the replacement is listening, including
          // backdated gift wraps whose timestamps cannot be used as a cursor.
          record.previous?.close();
          record.previous = null;
          options.oneose?.();
          scheduleRotation();
        },
      };
      const targets = choose(record.urls);
      inner = many
        ? raw.subscribeMap(targets.flatMap((url) => nextFilter.map((filter) => ({ url, filter }))), handlers)
        : raw.subscribeMany(targets, nextFilter, handlers);
      record.inner = inner;
      if (record.closed) inner.close();
    };
    const stopInner = () => {
      version++;
      clearTimeout(rotation);
      rotation = null;
      const previous = record.previous, inner = record.inner;
      record.previous = record.inner = null;
      previous?.close();
      inner?.close();
    };
    record.start = start;
    record.stopInner = stopInner;
    records.add(record);
    start();
    const subscription = {
      close() {
        record.closed = true;
        stopInner();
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
          for (const r of records) r.stopInner();
          raw.close?.(old.filter((u) => !next.includes(u)));
          for (const r of records)
            if (!r.closed)
              r.start();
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
            !configuredOnly || selected.includes(url),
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
