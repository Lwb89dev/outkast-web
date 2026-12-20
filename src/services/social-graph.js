import { BoundedMap } from "../lib/bounded-collections.js";
import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
import { bulkRelays } from "../lib/safe-url.js";
import { relayBusy } from "./guarded-socket.js";
// Contact lists are the heaviest thing the app downloads (often 50-200 kB each, a thousand of them per ring). Every
// relay returns the same replaceable lists, so asking six of them only multiplied the bytes: measured on a real
// account, 250 MB in the first 30 s, which locked the browser and spent damus' per-IP budget before notifications.
export const GRAPH_RELAYS = 3;
const RING_CONCURRENCY = 2;
// At most GRAPH_RELAYS relays, leaving out those that asked us to slow down (unless every one did).
export function graphRelays(list) {
  const candidates = bulkRelays(list);
  const calm = candidates.filter((url) => !relayBusy(url));
  return (calm.length ? calm : candidates).slice(0, GRAPH_RELAYS);
}
export const contactKeys = (event) => [
  ...new Set(
    (event?.tags || [])
      .filter((t) => t[0] === "p" && /^[a-f0-9]{64}$/.test(t[1]))
      .map((t) => t[1]),
  ),
];
export function latestContacts(events) {
  const latest = new Map();
  for (const e of events) {
    if (
      e.kind !== 3 ||
      !verifyEvent(e) ||
      e.created_at > Date.now() / 1000 + 300
    )
      continue;
    const old = latest.get(e.pubkey);
    if (
      !old ||
      e.created_at > old.created_at ||
      (e.created_at === old.created_at && e.id < old.id)
    )
      latest.set(e.pubkey, e);
  }
  return latest;
}
export function buildTrust(owner, follows, events, minimum = 1) {
  return assembleTrust(owner, follows, latestContacts(events), minimum);
}
function assembleTrust(owner, follows, latest, minimum) {
  const endorsements = new Map(),
    direct = new Set(follows);
  for (const [author, event] of latest) {
    if (!direct.has(author) || author === owner) continue;
    for (const key of contactKeys(event)) {
      if (key === owner || direct.has(key)) continue;
      if (!endorsements.has(key)) {
        if (endorsements.size >= 20000) continue;
        endorsements.set(key, new Set());
      }
      if (endorsements.get(key).size < 64) endorsements.get(key).add(author);
    }
  }
  const second = new Set(
    [...endorsements]
      .filter(([, by]) => by.size >= minimum)
      .sort((a, b) => b[1].size - a[1].size || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .slice(0, 5000)
      .map(([key]) => key),
  );
  return {
    direct,
    second,
    endorsements,
    trusted: new Set([owner, ...direct, ...second].filter(Boolean)),
  };
}
// --- Third ring of the web of trust ---------------------------------------------------------------------
// Level 1 = people I follow, level 2 = people they follow, level 3 = people THOSE follow. Levels 1-2 keep
// their own, stricter treatment (feed filters); level 3 only widens what Orbit may call "traction".
// Everything is bounded: only the best-endorsed level-2 authors are read, each list is read once and
// discarded after counting, and the result is capped.
// Contact lists read for each ring. They average about 75 kB, so these caps are the graph's bandwidth: 1000 + 2000
// lists measured at over 200 MB per relay on a real account, enough to lock the browser.
export const FIRST_RING_AUTHORS = 500; // contact lists of the people one follows
export const WIDE_AUTHORS = 500; // level-2 contact lists fetched
export const WIDE_MEMBERS = 40000; // level-3 accounts kept
const WIDE_COUNTED = 120000; // distinct accounts counted while loading
const WIDE_PER_LIST = 3000; // follows read from one list
export function createWideCounter() {
  const counts = new Map(),
    seen = new Set();
  return {
    get authors() {
      return seen.size;
    },
    // A contact list counts once per author, whichever relay it came from first.
    add(event) {
      if (seen.has(event.pubkey)) return false;
      seen.add(event.pubkey);
      let read = 0;
      for (const key of contactKeys(event)) {
        if (++read > WIDE_PER_LIST) break;
        const known = counts.get(key);
        if (known !== undefined) counts.set(key, known + 1);
        else if (counts.size < WIDE_COUNTED) counts.set(key, 1);
      }
      return true;
    },
    members(graph, owner, minimum = 1) {
      const eligible = [];
      for (const [key, n] of counts) {
        if (
          n >= minimum &&
          key !== owner &&
          !graph.direct.has(key) &&
          !graph.second.has(key)
        )
          eligible.push([key, n]);
      }
      if (eligible.length > WIDE_MEMBERS) {
        eligible.sort(
          (a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0),
        );
        eligible.length = WIDE_MEMBERS;
      }
      const out = new Set();
      for (const [key] of eligible) out.add(key);
      return out;
    },
  };
}
// Pure helper: the third ring from a list of contact events (used by tests and tools).
export function buildWide(graph, owner, events, minimum = 1) {
  const counter = createWideCounter();
  for (const event of latestContacts(events).values())
    if (graph.second.has(event.pubkey)) counter.add(event);
  return counter.members(graph, owner, minimum);
}
export const withinWeb = (graph, key) =>
  graph.trusted.has(key) || !!graph.third?.has(key);

export function createTrustGraph({ pool, getRelays, onChange = () => {}, onWide = () => {}, ready = () => Promise.resolve() }) {
  let owner = null,
    follows = [],
    minimum = 1,
    subs = [],
    epoch = 0,
    events = new Map(),
    loading = false,
    completed = 0,
    chunks = 0,
    timeout,
    refreshTimer,
    eventChars = 0,
    startedWith = null;
  let wide = null,
    wideSubs = [],
    wideTimer = null,
    wideLoading = false,
    widePlanned = 0,
    wideDone = 0,
    third = new Set();
  let graph = buildTrust(null, [], []);
  graph.third = third;
  const refresh = () => {
    graph = assembleTrust(owner, follows, events, minimum);
    graph.third = third;
    onChange();
  };
  // Widening is the slow, optional part: it must never delay or reshuffle what the feeds already show.
  const publishWide = () => {
    if (wideTimer) return;
    wideTimer = setTimeout(() => {
      wideTimer = null;
      if (!wide) return;
      third = wide.members(graph, owner, minimum);
      graph.third = third;
      onWide();
    }, 4000);
    wideTimer.unref?.();
  };
  const loadWide = (token) => {
    if (token !== epoch || !owner || wide) return;
    const authors = [...graph.second].slice(0, WIDE_AUTHORS);
    if (!authors.length) return;
    wide = createWideCounter();
    wideLoading = true;
    widePlanned = Math.ceil(authors.length / 100);
    wideDone = 0;
    const queue = [];
    for (let i = 0; i < authors.length; i += 100) queue.push(authors.slice(i, i + 100));
    const deadline = setTimeout(() => stopWide(true), 90000);
    deadline.unref?.();
    const next = () => {
      if (token !== epoch) return;
      const batch = queue.shift();
      if (!batch) {
        if (wideDone >= widePlanned) {
          clearTimeout(deadline);
          stopWide(true);
        }
        return;
      }
      const wanted = new Set(batch);
      let closed = false;
      const done = () => {
        if (closed) return;
        closed = true;
        sub.close();
        wideDone++;
        publishWide();
        next();
      };
      const sub = pool.subscribeMany(
        graphRelays(getRelays()),
        { kinds: [3], authors: batch, limit: batch.length * 2 },
        {
          onevent(e) {
            if (token !== epoch || !wanted.has(e.pubkey) || e.kind !== 3) return;
            if (e.created_at > Date.now() / 1000 + 300 || !verifyEvent(e)) return;
            if (wide?.add(e)) publishWide();
          },
          oneose: done,
        },
      );
      wideSubs.push(sub);
      const guard = setTimeout(done, 8000);
      guard.unref?.();
    };
    for (let i = 0; i < 3; i++) next();
  };
  const stopWide = (publish = false) => {
    wideSubs.forEach((sub) => sub.close());
    wideSubs = [];
    wideLoading = false;
    if (publish && wide) {
      third = wide.members(graph, owner, minimum);
      graph.third = third;
      onWide();
    }
  };
  const scheduleRefresh = () => {
    if (refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      refresh();
    }, 200);
    refreshTimer.unref?.();
  };
  return {
    get graph() {
      return graph;
    },
    get loading() {
      return loading;
    },
    // Progress of the third ring: { loading, done, planned, members }.
    get wide() {
      return { loading: wideLoading, done: wideDone, planned: widePlanned, members: third.size };
    },
    get coverage() {
      return {
        loaded: events.size,
        total: follows.length,
        limited: follows.length > FIRST_RING_AUTHORS,
      };
    },
    start(identity, direct, threshold = 1) {
      // The same person, follows and threshold: what is loading or loaded stays. Callers ask again on every contact
      // list event and again at EOSE; restarting each time downloaded every ring from the beginning.
      const signature = JSON.stringify([identity, [...direct].sort(), threshold]);
      if (signature === startedWith && owner) return;
      this.stop();
      startedWith = signature;
      owner = identity;
      follows = [...direct];
      minimum = threshold;
      const token = epoch;
      refresh();
      if (!owner || !follows.length) return;
      loading = true;
      completed = 0;
      chunks = Math.ceil(Math.min(follows.length, FIRST_RING_AUTHORS) / 100);
      onChange();
      const finish = () => {
        if (token !== epoch || !loading) return;
        loading = false;
        clearTimeout(timeout);
        if (refreshTimer) {
          clearTimeout(refreshTimer);
          refreshTimer = null;
          refresh();
        } else {
          onChange();
        }
        // The first ring is settled: widen from the final graph.
        const later = setTimeout(() => loadWide(token), 120);
        later.unref?.();
      };
      const queue = [];
      for (let i = 0; i < Math.min(follows.length, FIRST_RING_AUTHORS); i += 100) queue.push(follows.slice(i, i + 100));
      // A few blocks at a time, each closed at EOSE: ten open subscriptions per relay is what relays refuse
      // ("too many subscriptions"), and the lists of people one follows need no live updates.
      const next = () => {
        if (token !== epoch) return;
        const authors = queue.shift();
        if (!authors) return;
        const wanted = new Set(authors);
        let settled = false, sub = null;
        const done = () => {
          if (settled || token !== epoch) return;
          settled = true;
          // Closed before the next block opens; deferred only if EOSE came back synchronously.
          if (sub) sub.close();
          else queueMicrotask(() => sub?.close());
          if (++completed >= chunks) finish();
          next();
        };
        sub = pool.subscribeMany(
          graphRelays(getRelays()),
          { kinds: [3], authors, limit: authors.length * 2 },
          {
            onevent(e) {
              if (
                token !== epoch ||
                !wanted.has(e.pubkey) ||
                !verifyEvent(e) ||
                e.created_at > Date.now() / 1000 + 300
              )
                return;
              const old = events.get(e.pubkey);
              if (
                !old ||
                e.created_at > old.created_at ||
                (e.created_at === old.created_at && e.id < old.id)
              ) {
                const nextChars =
                  eventChars -
                  (old ? JSON.stringify(old).length : 0) +
                  JSON.stringify(e).length;
                if (nextChars > 8 * 1024 * 1024) return;
                eventChars = nextChars;
                events.set(e.pubkey, e);
                scheduleRefresh();
              }
            },
            oneose: done,
          },
        );
        subs.push(sub);
        const guard = setTimeout(done, 10000);
        guard.unref?.();
      };
      // What the reader is waiting for (notifications) gets the relays' bandwidth first.
      Promise.resolve(ready()).catch(() => {}).then(() => {
        if (token !== epoch) return;
        timeout = setTimeout(finish, 30000);
        timeout.unref?.();
        for (let i = 0; i < RING_CONCURRENCY; i++) next();
      });
    },
    stop() {
      epoch++;
      startedWith = null;
      clearTimeout(timeout);
      clearTimeout(refreshTimer);
      refreshTimer = null;
      eventChars = 0;
      subs.forEach((s) => s.close());
      subs = [];
      events = new Map();
      loading = false;
      clearTimeout(wideTimer);
      wideTimer = null;
      stopWide();
      wide = null;
      third = new Set();
      owner = null;
      follows = [];
      graph = buildTrust(null, [], []);
      graph.third = third;
    },
  };
}
export function createProfileGraph({ pool, getRelays, onChange = () => {} }) {
  const views = new BoundedMap(100);
  let subs = [],
    epoch = 0,
    expiry;
  return {
    get(key) {
      return (
        views.get(key) || {
          following: [],
          followers: [],
          loading: true,
          partial: true,
        }
      );
    },
    watch(key, limit = 500, { followers = true } = {}) {
      this.stop();
      const token = epoch;
      const contacts = new Map(),
        candidates = new Set();
      let loading = true,
        pending = new Set(),
        timer;
      const update = () => {
        if (token !== epoch) return;
        const owner = contacts.get(key);
        views.set(key, {
          following: contactKeys(owner),
          followingKnown: !!owner,
          followers: [...candidates].filter(
            (p) =>
              contacts.has(p) && contactKeys(contacts.get(p)).includes(key),
          ),
          loading,
          partial: true,
          limit,
        });
        onChange(key);
      };
      const ingest = (e) => {
        if (
          token !== epoch ||
          e.kind !== 3 ||
          !verifyEvent(e) ||
          e.created_at > Date.now() / 1000 + 300
        )
          return;
        const old = contacts.get(e.pubkey);
        if (
          !old ||
          e.created_at > old.created_at ||
          (e.created_at === old.created_at && e.id < old.id)
        ) {
          contacts.set(e.pubkey, e);
          update();
        }
      };
      const flush = () => {
        if (token !== epoch) return;
        const authors = [...pending];
        pending.clear();
        for (let i = 0; i < authors.length; i += 100)
          subs.push(
            pool.subscribeMany(
              graphRelays(getRelays()),
              { kinds: [3], authors: authors.slice(i, i + 100), limit: 200 },
              { onevent: ingest },
            ),
          );
      };
      subs.push(
        pool.subscribeMany(
          graphRelays(getRelays()),
          { kinds: [3], authors: [key], limit: 1 },
          { onevent: ingest },
        ),
      );
      if (followers) subs.push(
        pool.subscribeMany(
          graphRelays(getRelays()),
          { kinds: [3], "#p": [key], limit },
          {
            onevent(e) {
              if (
                token !== epoch ||
                !verifyEvent(e) ||
                e.pubkey === key ||
                candidates.size >= limit ||
                !contactKeys(e).includes(key)
              )
                return;
              if (!candidates.has(e.pubkey)) {
                candidates.add(e.pubkey);
                pending.add(e.pubkey);
                clearTimeout(timer);
                timer = setTimeout(flush, 20);
              }
            },
            oneose() {
              if (token !== epoch) return;
              loading = false;
              flush();
              update();
            },
          },
        ),
      );
      else loading = false;
      expiry = setTimeout(() => {
        if (token === epoch) {
          loading = false;
          flush();
          update();
        }
      }, 8000);
      expiry.unref?.();
      update();
    },
    stop() {
      epoch++;
      clearTimeout(expiry);
      subs.forEach((s) => s.close());
      subs = [];
    },
  };
}
