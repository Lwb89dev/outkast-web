import { BoundedMap } from "../lib/bounded-collections.js";
import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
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
      .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))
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
export function createTrustGraph({ pool, getRelays, onChange = () => {} }) {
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
    eventChars = 0;
  let graph = buildTrust(null, [], []);
  const refresh = () => {
    graph = assembleTrust(owner, follows, events, minimum);
    onChange();
  };
  const scheduleRefresh = () => {
    if (refreshTimer) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = null;
      refresh();
    }, 40);
    refreshTimer.unref?.();
  };
  return {
    get graph() {
      return graph;
    },
    get loading() {
      return loading;
    },
    get coverage() {
      return {
        loaded: events.size,
        total: follows.length,
        limited: follows.length > 1000,
      };
    },
    start(identity, direct, threshold = 1) {
      this.stop();
      owner = identity;
      follows = [...direct];
      minimum = threshold;
      const token = epoch;
      refresh();
      if (!owner || !follows.length) return;
      loading = true;
      completed = 0;
      chunks = Math.ceil(Math.min(follows.length, 1000) / 100);
      onChange();
      const finish = () => {
        if (token !== epoch) return;
        loading = false;
        clearTimeout(timeout);
        onChange();
      };
      timeout = setTimeout(finish, 8000);
      timeout.unref?.();
      for (let i = 0; i < Math.min(follows.length, 1000); i += 100) {
        const authors = follows.slice(i, i + 100);
        subs.push(
          pool.subscribeMany(
            getRelays().slice(0, 4),
            { kinds: [3], authors, limit: authors.length * 2 },
            {
              onevent(e) {
                if (
                  token !== epoch ||
                  !authors.includes(e.pubkey) ||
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
              oneose() {
                if (++completed >= chunks) finish();
              },
            },
          ),
        );
      }
    },
    stop() {
      epoch++;
      clearTimeout(timeout);
      clearTimeout(refreshTimer);
      refreshTimer = null;
      eventChars = 0;
      subs.forEach((s) => s.close());
      subs = [];
      events = new Map();
      loading = false;
      owner = null;
      follows = [];
      graph = buildTrust(null, [], []);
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
    watch(key, limit = 500) {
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
              getRelays().slice(0, 4),
              { kinds: [3], authors: authors.slice(i, i + 100), limit: 200 },
              { onevent: ingest },
            ),
          );
      };
      subs.push(
        pool.subscribeMany(
          getRelays().slice(0, 4),
          { kinds: [3], authors: [key], limit: 1 },
          { onevent: ingest },
        ),
      );
      subs.push(
        pool.subscribeMany(
          getRelays().slice(0, 4),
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
