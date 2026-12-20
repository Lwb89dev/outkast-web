import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
import { pollDefinition } from "./social-content.js";
import { BoundedSet } from "../lib/bounded-collections.js";
export function eventAddress(e) {
  if (e.kind === 0 || e.kind === 3 || (e.kind >= 10000 && e.kind < 20000))
    return `${e.kind}:${e.pubkey}:`;
  if (e.kind >= 30000 && e.kind < 40000)
    return `${e.kind}:${e.pubkey}:${e.tags.find((t) => t[0] === "d")?.[1] || ""}`;
  return null;
}
export function deletedBy(event, deletions) {
  if (event.kind === 5) return false;
  const address = eventAddress(event);
  return [...deletions].some(
    (d) =>
      d.kind === 5 &&
      d.pubkey === event.pubkey &&
      d.tags.some(
        (t) =>
          (t[0] === "e" && t[1] === event.id) ||
          (t[0] === "a" &&
            address &&
            t[1] === address &&
            event.created_at <= d.created_at),
      ),
  );
}
export function createEventStore({
  maxEvents = 6000,
  maxChars = 8 * 1024 * 1024,
  maxDeletions = 1024,
} = {}) {
  const events = new Map(),
    deletions = new Map(),
    latest = new Map(),
    listeners = new Set();
  let pending = false,
    revision = 0,
    deletionRevision = 0,
    chars = 0,
    changed = [],
    cachedValuesRevision = -1,
    cachedValues = [];
  const sizes = new Map(),
    deletedIds = new Set(),
    deletedAddresses = new Map();
  function indexDeletion(d) {
    for (const tag of d.tags) {
      if (tag[0] === "e") deletedIds.add(d.pubkey + ":" + tag[1]);
      if (tag[0] === "a") {
        const key = d.pubkey + ":" + tag[1];
        deletedAddresses.set(
          key,
          Math.max(deletedAddresses.get(key) || 0, d.created_at),
        );
      }
    }
  }
  function isDeleted(e) {
    if (!e || e.kind === 5) return false;
    if (deletedIds.has(e.pubkey + ":" + e.id)) return true;
    const address = eventAddress(e);
    return (
      !!address &&
      (deletedAddresses.get(e.pubkey + ":" + address) ?? -1) >= e.created_at
    );
  }
  const notify = () => {
    if (pending) return;
    pending = true;
    queueMicrotask(() => {
      pending = false;
      const batch = changed;
      changed = [];
      for (const listener of listeners) listener(batch);
    });
  };
  return {
    events,
    deletions,
    get revision() {
      return revision;
    },
    get deletionRevision() {
      return deletionRevision;
    },
    get sizeChars() {
      return chars;
    },
    put(event) {
      if (events.has(event.id) || !verifyEvent(event)) return false;
      if (event.kind === 1068) {
        try { pollDefinition(event); } catch { return false; }
      }
      events.set(event.id, event);
      const size = JSON.stringify(event).length;
      sizes.set(event.id, size);
      chars += size;
      revision++;
      changed.push(event);
      if (event.kind === 5) {
        deletionRevision++;
        deletions.set(event.id, event);
        indexDeletion(event);
        if (deletions.size > maxDeletions) {
          deletions.delete(deletions.keys().next().value);
          deletedIds.clear();
          deletedAddresses.clear();
          for (const deletion of deletions.values()) indexDeletion(deletion);
        }
      }
      const address = eventAddress(event);
      if (address) {
        const previous = latest.get(address);
        if (
          !previous ||
          event.created_at > previous.created_at ||
          (event.created_at === previous.created_at && event.id < previous.id)
        )
          latest.set(address, event);
      }
      while (events.size > maxEvents || chars > maxChars) {
        const id = events.keys().next().value,
          old = events.get(id);
        const a = eventAddress(old);
        if (a && latest.get(a)?.id === id) latest.delete(a);
        chars -= sizes.get(id);
        sizes.delete(id);
        events.delete(id);
      }
      notify();
      return true;
    },
    get: (id) => events.get(id),
    isDeleted,
    visible(e) {
      const a = eventAddress(e);
      return !isDeleted(e) && (!a || latest.get(a)?.id === e.id);
    },
    values() {
      if (cachedValuesRevision !== revision) {
        const out = [];
        for (const e of events.values())
          if (e.kind !== 5 && this.visible(e)) out.push(e);
        cachedValues = out;
        cachedValuesRevision = revision;
      }
      return cachedValues;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
// Deletion requests (kind 5) for what the store holds. Each id and address is asked once, in blocks of 250 that
// close at EOSE: the watcher used to hold one live REQ per block on every relay (seven or eight per relay on a
// real account), which counts against relays' subscription limits. Deletions published while a note is on
// screen still arrive through the open interaction stream of the visible notes, which includes kind 5.
export const DELETION_BLOCK = 250;
export function createDeletionWatcher({ pool, getRelays, store }) {
  const asked = { "#e": new BoundedSet(50000), "#a": new BoundedSet(20000) };
  const open = new Set();
  let timer, askedOn = "";
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      refresh();
    }, 250);
    timer.unref?.();
  };
  function refresh() {
    const events = [...store.events.values()].filter((e) => e.kind !== 5);
    const urls = getRelays();
    if (!urls.length) return;
    // Different relays have not been asked yet.
    const signature = JSON.stringify(urls);
    if (signature !== askedOn) {
      askedOn = signature;
      asked["#e"].clear();
      asked["#a"].clear();
    }
    for (const [field, values] of [
      ["#e", events.map((e) => e.id)],
      ["#a", [...new Set(events.map(eventAddress).filter(Boolean))]],
    ]) {
      const fresh = values.filter((v) => !asked[field].has(v));
      for (let i = 0; i < fresh.length; i += DELETION_BLOCK) {
        const chunk = fresh.slice(i, i + DELETION_BLOCK);
        for (const v of chunk) asked[field].add(v);
        let sub = null, done = false;
        // A relay that never answers must not keep the request open.
        const limit = setTimeout(() => finish(), 10000);
        limit.unref?.();
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(limit);
          open.delete(finish);
          if (sub) sub.close();
          else queueMicrotask(() => sub?.close());
        };
        open.add(finish);
        sub = pool.subscribeMany(urls, { kinds: [5], [field]: chunk, limit: 500 }, {
          onevent: (e) => store.put(e),
          oneose: finish,
          once: true,
        });
        if (done) sub.close();
      }
    }
  }
  const unsubscribe = store.subscribe(schedule);
  return {
    refresh,
    close() {
      unsubscribe();
      clearTimeout(timer);
      for (const finish of [...open]) finish();
    },
  };
}
