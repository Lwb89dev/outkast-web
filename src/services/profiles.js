import { BoundedMap } from "../lib/bounded-collections.js";
import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
import { publicNetworkUrl, bulkRelays } from "../lib/safe-url.js";
export const avatarUrl = (value) => publicNetworkUrl(value);
export function cleanProfile(profile) {
  if (!profile || Array.isArray(profile) || typeof profile !== "object")
    return {};
  const clean = Object.fromEntries(
    Object.entries(profile)
      .filter(([, v]) => typeof v === "string")
      .slice(0, 100)
      .map(([k, v]) => [k, v.slice(0, 16000)]),
  );
  if (typeof profile.bot === "boolean") clean.bot = profile.bot;
  return clean;
}
// Names are untrusted text. Bidi overrides can visually reorder neighbouring UI, zero-width and
// filler characters make two different people look identical or nameless. ZWJ (U+200D) stays so
// that emoji sequences keep working.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\u2800\u3164\ufeff\uffa0]/gu;
export function cleanName(value) {
  return typeof value === "string"
    ? value.replace(INVISIBLE, "").replace(/\s+/g, " ").trim().slice(0, 100)
    : "";
}
export function profileName(key, profile) {
  return cleanName(profile?.display_name) || cleanName(profile?.name) || "Utente Nostr";
}
export function createProfiles({
  pool,
  getRelays,
  storage = globalThis.localStorage,
  onChange = () => {},
  now = () => Date.now(),
}) {
  const profiles = new BoundedMap(800),
    events = new Map(),
    pending = new Map(),
    misses = new Map(),
    fetched = new Map();
  let queue = new Set(),
    timer,
    persistTimer;
  const finishes = new Set();
  function persistNow() {
    try {
      const rows = [];
      let bytes = 0;
      for (const event of [...events.values()].slice(-200).reverse()) {
        const row = { event, fetchedAt: fetched.get(event.pubkey) || 0 };
        bytes += JSON.stringify(row).length;
        if (bytes > 2 * 1024 * 1024) break;
        rows.unshift(row);
      }
      storage?.setItem("outkast-public-profiles-v2", JSON.stringify(rows));
    } catch {}
  }
  function persist() {
    if (persistTimer) return;
    if (events.size < 2) return persistNow();
    persistTimer = setTimeout(() => {
      persistTimer = null;
      persistNow();
    }, 1000);
    persistTimer.unref?.();
  }
  function ingest(event, save = true) {
    if (
      !event ||
      event.kind !== 0 ||
      typeof event.content !== "string" ||
      event.content.length > 64000 ||
      !verifyEvent(event) ||
      event.created_at > now() / 1000 + 300
    )
      return false;
    const old = events.get(event.pubkey);
    if (save) fetched.set(event.pubkey, now());
    if (
      old &&
      (old.created_at > event.created_at ||
        (old.created_at === event.created_at && old.id <= event.id))
    ) {
      if (save && old.id === event.id) persist();
      return false;
    }
    try {
      const p = JSON.parse(event.content);
      if (!p || Array.isArray(p) || typeof p !== "object") return false;
      const clean = cleanProfile(p);
      events.set(event.pubkey, event);
      profiles.set(event.pubkey, clean);
      if (events.size > 800) {
        const oldest = events.keys().next().value;
        events.delete(oldest);
        profiles.delete(oldest);
        fetched.delete(oldest);
      }
      misses.delete(event.pubkey);
      pending.get(event.pubkey)?.resolve(clean);
      if (save) {
        persist();
        onChange(event.pubkey, clean);
      }
      return true;
    } catch {
      return false;
    }
  }
  try {
    const raw =
      storage?.getItem("outkast-public-profiles-v2") ||
      storage?.getItem("outkast-public-profiles-v1") ||
      "[]";
    const cached = raw.length <= 2 * 1024 * 1024 ? JSON.parse(raw) : [];
    if (Array.isArray(cached))
      cached.slice(-200).forEach((entry) => {
        const event = entry.event || entry;
        if (ingest(event, false))
          fetched.set(
            event.pubkey,
            Math.min(now(), Number(entry.fetchedAt) || 0),
          );
      });
  } catch {}
  function flush() {
    const keys = [...queue];
    queue.clear();
    for (let i = 0; i < keys.length; i += 100) {
      const chunk = keys.slice(i, i + 100);
      let subscription,
        ended = false;
      const finish = () => {
        if (ended) return;
        ended = true;
        finishes.delete(finish);
        clearTimeout(timeout);
        subscription?.close();
        for (const key of chunk) {
          pending.get(key)?.resolve(profiles.get(key) || {});
          pending.delete(key);
          if (!profiles.has(key)) misses.set(key, now());
          if (misses.size > 1000) misses.delete(misses.keys().next().value);
        }
      };
      finishes.add(finish);
      const timeout = setTimeout(finish, 4500);
      timeout.unref?.();
      try {
        subscription = pool.subscribeMany(
          bulkRelays(getRelays()),
          { kinds: [0], authors: chunk, limit: chunk.length * 2 },
          { onevent: (event) => ingest(event), oneose: finish },
        );
        if (ended) subscription.close();
      } catch {
        finish();
      }
    }
  }
  return {
    profiles,
    events,
    ingest,
    clear() {
      clearTimeout(persistTimer); persistTimer = null;
      events.clear(); profiles.clear(); misses.clear(); fetched.clear();
      try { storage?.removeItem("outkast-public-profiles-v1"); storage?.removeItem("outkast-public-profiles-v2"); } catch {}
    },
    close() {
      clearTimeout(timer);
      clearTimeout(persistTimer);
      for (const finish of [...finishes]) finish();
      persistNow();
    },
    request(key, { refresh = false } = {}) {
      if (!/^[a-f0-9]{64}$/.test(key)) return Promise.resolve({});
      const cached = events.get(key);
      if (!refresh && cached && fetched.get(key) > now() - 300000)
        return Promise.resolve(profiles.get(key));
      if (pending.has(key)) return pending.get(key).promise;
      if (!refresh && misses.get(key) > now() - 30000)
        return Promise.resolve(profiles.get(key) || {});
      if (pending.size >= 400) return Promise.resolve(profiles.get(key) || {});
      let resolve;
      const promise = new Promise((r) => {
        resolve = r;
      });
      pending.set(key, { promise, resolve });
      queue.add(key);
      clearTimeout(timer);
      timer = setTimeout(flush, 8);
      return profiles.has(key) ? Promise.resolve(profiles.get(key)) : promise;
    },
    invalidate(key) {
      profiles.delete(key);
      events.delete(key);
      persist();
    },
  };
}
