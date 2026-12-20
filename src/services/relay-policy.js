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
// ---- per-relay request legs ------------------------------------------------------------------------------
// Measured on a real account, the app had up to 71 REQs open on one relay within six seconds of sign-in, and
// relays answered with "too many subscriptions for a non-member" / "too many concurrent REQs", dropping
// notifications among the rest. So, as nostrich does, every relay gets its own REQ ("leg") and its own line:
//  - at most MAX_PENDING_PER_RELAY legs wait for EOSE on one relay; an EOSE'd leg frees its slot and keeps
//    listening. Both pools share the count.
//  - a relay that says "too many subscriptions" or "too many concurrent" teaches its limit: legs past it wait.
//    Subscriptions are counted in filters: mammut.nostr.info accepted seven one-filter REQs but turned away the
//    six-filter notification REQ with a few others open. A priority leg first in line is not overtaken, so the
//    short requests drain and it gets in.
//  - a relay that rate-limits us or cannot be reached is paused with a growing, jittered back-off. Live legs
//    wait for it; one-shot legs (queries) skip it, since the other relays answer them.
//  - other refusals ("blocked:", "auth-required:", "invalid:") end that leg only.
export const MAX_PENDING_PER_RELAY = 8;
const MIN_LEARNED_LIMIT = 3;
const RETRY_BASE_MS = 5000;
const RETRY_MAX_MS = 5 * 60 * 1000;
const RETRY_ATTEMPTS = 5;
// A learned limit may be a moment's crowding: while legs wait behind it, it is probed one higher this often.
const PROBE_MS = 30000;
const TOO_MANY_OPEN = /too many (subscriptions|subs|open)/i;
const TOO_MANY_PENDING = /too many (concurrent|req)/i;
const RATE_LIMITED = /rate.?limit|too many/i;
// NIP-01 machine-readable refusals look like "prefix: message"; nostr-tools' own connection failures do not.
const RELAY_REFUSAL = /^[a-z-]+:/i;
// Equal jitter: half the window fixed, half random, so clients that lost a relay together do not return together.
export const retryDelay = (attempt, random = Math.random) => {
  const ceiling = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.min(attempt, 10));
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
};
// Indexers hold profiles, contact lists and other replaceable lists for the whole network and nothing else;
// purplepag.es refuses anything without kinds. Notes, reactions and deletions sent to them only cost bandwidth.
export const INDEXER_RELAYS = new Set(["wss://purplepag.es", "wss://user.kindpag.es"]);
const indexerKind = (kind) => kind === 0 || kind === 3 || (kind >= 10000 && kind < 20000);
export const relayServes = (url, filters) =>
  !INDEXER_RELAYS.has(url) ||
  filters.every((f) => Array.isArray(f.kinds) && f.kinds.length > 0 && f.kinds.every(indexerKind));
// Filters one REQ may carry: strfry and nostream refuse a REQ past about ten.
export const MAX_FILTERS_PER_REQ = 10;
const slots = new Map();
const slotFor = (url) => {
  if (!slots.has(url))
    slots.set(url, { url, pending: 0, open: 0, maxPending: MAX_PENDING_PER_RELAY, maxOpen: Infinity, queue: [], live: new Set(), pausedUntil: 0, failures: 0, wake: null, probe: null });
  return slots.get(url);
};
const paused = (slot) => slot.pausedUntil > Date.now();
// `open` and `maxOpen` count filters. A leg wider than the learned limit still goes out on an otherwise empty relay.
const fits = (slot, weight) => slot.open === 0 || slot.open + weight <= slot.maxOpen;
const admits = (slot, weight = 1) => !paused(slot) && slot.pending < slot.maxPending && fits(slot, weight);
// One-shot legs do not wait for a relay that is paused or full of live subscriptions: the others answer them.
const blocked = (slot, weight) => paused(slot) || !fits(slot, weight);
const pump = (slot) => {
  // In order; a narrow leg may pass a wide one that does not fit yet, but nothing passes a waiting priority leg.
  for (let i = 0; i < slot.queue.length && !paused(slot) && slot.pending < slot.maxPending; ) {
    const next = slot.queue[i];
    if (next.closed) slot.queue.splice(i, 1);
    else if (fits(slot, next.weight)) {
      slot.queue.splice(i, 1);
      next.open();
    } else if (next.priority) break;
    else i++;
  }
  if (slot.queue.length && slot.maxOpen !== Infinity && !slot.probe) {
    slot.probe = setTimeout(() => {
      slot.probe = null;
      slot.maxOpen++;
      pump(slot);
    }, PROBE_MS);
    slot.probe.unref?.();
  }
};
const pause = (slot) => {
  // A burst of refusals from one relay is one pause, not one longer back-off per refused leg.
  if (paused(slot)) return;
  slot.pausedUntil = Date.now() + retryDelay(slot.failures++);
  // One-shot legs in line would only wait for the relay.
  for (const leg of slot.queue.filter((l) => l.once)) leg.skip();
  clearTimeout(slot.wake);
  slot.wake = setTimeout(() => {
    slot.wake = null;
    pump(slot);
  }, slot.pausedUntil - Date.now());
  slot.wake.unref?.();
};
export const relayLimits = (url) => {
  const slot = slots.get(url);
  return slot
    ? { pending: slot.pending, open: slot.open, queued: slot.queue.length, maxPending: slot.maxPending, maxOpen: slot.maxOpen, paused: paused(slot) }
    : { pending: 0, open: 0, queued: 0, maxPending: MAX_PENDING_PER_RELAY, maxOpen: Infinity, paused: false };
};
// Tests only: forget what relays taught.
export const resetRelayLimits = () => {
  for (const slot of slots.values()) {
    clearTimeout(slot.wake);
    clearTimeout(slot.probe);
  }
  slots.clear();
};
function openLeg(raw, url, wire, handlers, { once, priority, onSettled }) {
  const slot = slotFor(url);
  // `weight` is the leg's filters: relays such as mammut.nostr.info count subscriptions per filter.
  const leg = { url, once, priority, weight: wire.length, closed: false, holding: false, live: false, settled: false, eosed: false, attempts: 0, sub: null, run: 0 };
  // Takes the leg off the wire (or out of the count) without deciding what happens next.
  const detach = () => {
    leg.run++;
    const sub = leg.sub;
    leg.sub = null;
    if (leg.holding) {
      leg.holding = false;
      slot.pending--;
    }
    if (leg.live) {
      leg.live = false;
      slot.open -= leg.weight;
      slot.live.delete(leg);
    }
    sub?.close();
  };
  const settle = () => {
    if (leg.settled) return;
    leg.settled = true;
    onSettled(leg);
  };
  const retry = () => {
    if (leg.closed || leg.once || leg.attempts >= RETRY_ATTEMPTS) return false;
    leg.attempts++;
    enqueue();
    return true;
  };
  leg.skip = () => {
    const at = slot.queue.indexOf(leg);
    if (at !== -1) slot.queue.splice(at, 1);
    settle();
  };
  // Gives its place on a full relay to a priority leg and waits in line again; it keeps what it already delivered.
  leg.evict = () => {
    detach();
    slot.queue.push(leg);
  };
  const refused = (reason) => {
    // Measured before this leg lets go of its own place.
    const others = slot.open - leg.weight, inFlight = slot.pending - (leg.holding ? 1 : 0);
    detach();
    if (leg.closed) return pump(slot);
    if (TOO_MANY_OPEN.test(reason)) {
      slot.maxOpen = Math.max(MIN_LEARNED_LIMIT, Math.min(slot.maxOpen, others));
      for (const waiting of slot.queue.filter((l) => l.once)) waiting.skip();
    } else if (TOO_MANY_PENDING.test(reason)) slot.maxPending = Math.max(MIN_LEARNED_LIMIT - 1, Math.min(slot.maxPending, inFlight));
    else if (RATE_LIMITED.test(reason) || (!leg.eosed && !RELAY_REFUSAL.test(reason))) pause(slot);
    else {
      pump(slot);
      return settle(); // a final refusal
    }
    // Asked again when the relay allows it; a refused leg will not send EOSE, so it must not hold the others up.
    if (!retry()) pump(slot);
    settle();
  };
  leg.open = () => {
    if (leg.closed) return;
    const run = ++leg.run;
    leg.holding = leg.live = true;
    slot.pending++;
    slot.open += leg.weight;
    slot.live.add(leg);
    const params = {
      ...handlers,
      onevent(event) {
        if (run === leg.run) handlers.onevent?.(event);
      },
      oneose() {
        if (run !== leg.run) return;
        leg.eosed = true;
        slot.failures = 0;
        if (leg.holding) {
          leg.holding = false;
          slot.pending--;
          pump(slot);
        }
        settle();
      },
      onclose(reasons) {
        if (run !== leg.run) return;
        refused(String((Array.isArray(reasons) ? reasons[0]?.reason : reasons) || ""));
      },
    };
    try {
      const sub = wire.length === 1
        ? raw.subscribeMany([url], wire[0], params)
        : raw.subscribeMap(wire.map((filter) => ({ url, filter })), params);
      if (run === leg.run) leg.sub = sub;
      else sub.close();
    } catch {
      if (run !== leg.run) return;
      detach();
      pump(slot);
      settle();
    }
  };
  const enqueue = () => {
    if (leg.closed) return;
    // A full relay: the most recent ordinary live subscriptions step aside until the priority leg fits.
    while (priority && !paused(slot) && !fits(slot, leg.weight)) {
      const ordinary = [...slot.live].reverse().find((l) => !l.priority && !l.once);
      if (!ordinary) break;
      ordinary.evict();
    }
    if (admits(slot, leg.weight) && !(priority ? false : slot.queue.some((l) => l.priority))) leg.open();
    else if (leg.once && blocked(slot, leg.weight)) settle();
    else if (priority) slot.queue.unshift(leg);
    else slot.queue.push(leg);
    pump(slot);
  };
  enqueue();
  leg.close = () => {
    if (leg.closed) return;
    leg.closed = true;
    const at = slot.queue.indexOf(leg);
    if (at !== -1) slot.queue.splice(at, 1);
    detach();
    pump(slot);
  };
  return leg;
}
// A query stops waiting this long after the stream goes quiet, once at least one relay has finished: one slow
// relay no longer holds every profile, thread and lookup for the full timeout.
export const QUERY_GRACE_MS = 1200;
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
      };
      delete handlers.oneose;
      delete handlers.onrelayeose;
      delete handlers.once;
      delete handlers.priority;
      const finished = () => {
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
      };
      const wire = many ? nextFilter : [nextFilter];
      const chosen = choose(record.urls);
      // Indexers only for what they hold; if every relay is an indexer, ask them anyway.
      const serving = chosen.filter((url) => relayServes(url, wire));
      const targets = serving.length ? serving : chosen;
      let waiting = targets.length;
      const legs = targets.map((url) =>
        openLeg(raw, url, wire, handlers, {
          once: !!options.once,
          priority: !!options.priority,
          onSettled(leg) {
            if (record.closed || token !== version) return;
            options.onrelayeose?.(leg.url);
            if (--waiting === 0) finished();
          },
        }),
      );
      inner = { close: () => legs.forEach((leg) => leg.close()) };
      record.inner = inner;
      if (!targets.length) queueMicrotask(finished);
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
          // One REQ per relay carrying all of that relay's filters (ten at most), not one REQ per filter: the
          // following feed's author blocks used to open a REQ each. Relays asked the same filters share a request.
          const byUrl = new Map();
          for (const r of requests) {
            if (!byUrl.has(r.url)) byUrl.set(r.url, []);
            byUrl.get(r.url).push(r.filter);
          }
          const grouped = new Map();
          for (const [url, filters] of byUrl)
            for (let i = 0; i < filters.length; i += MAX_FILTERS_PER_REQ) {
              const part = filters.slice(i, i + MAX_FILTERS_PER_REQ);
              const signature = JSON.stringify(part);
              if (!grouped.has(signature)) grouped.set(signature, { filters: part, urls: [] });
              grouped.get(signature).urls.push(url);
            }
          const subs = [...grouped.values()].map((r) =>
            subscribe(r.urls, r.filters.length === 1 ? r.filters[0] : r.filters, options),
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
              ended = false,
              answered = 0,
              quiet = null;
            const finish = () => {
              if (ended) return;
              ended = true;
              clearTimeout(timer);
              clearTimeout(quiet);
              sub?.close();
              resolve([...events.values()]);
            };
            const timer = setTimeout(finish, 6500);
            timer.unref?.();
            // Still flowing: whoever is sending gets more time.
            const settleWhenQuiet = () => {
              if (!answered || ended) return;
              clearTimeout(quiet);
              quiet = setTimeout(finish, QUERY_GRACE_MS);
              quiet.unref?.();
            };
            sub = subscribe(urls, filter, {
              onevent: (e) => {
                if (events.has(e.id)) return;
                const size = JSON.stringify(e).length;
                if (chars + size > 8 * 1024 * 1024 || events.size >= 10000)
                  return finish();
                chars += size;
                events.set(e.id, e);
                settleWhenQuiet();
              },
              onrelayeose: () => {
                answered++;
                settleWhenQuiet();
              },
              once: true,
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
