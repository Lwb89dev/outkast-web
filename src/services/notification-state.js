import { BoundedSet } from "../lib/bounded-collections.js";
export function createNotificationState({
  storage = localStorage,
  getIdentity,
}) {
  let ids = new BoundedSet(10000),
    identity = null;
  const key = () => `outkast-notifications-read:${identity}`;
  return {
    load() {
      identity = getIdentity();
      ids = new BoundedSet(10000);
      try {
        const saved = JSON.parse(storage.getItem(key()) || "[]");
        if (Array.isArray(saved)) ids = new BoundedSet(10000);
        for (const id of Array.isArray(saved) ? saved.slice(-10000) : [])
          if (typeof id === "string") ids.add(id);
      } catch {}
    },
    isRead: (id) => ids.has(id),
    mark(events) {
      if (identity !== getIdentity() || !identity) return;
      for (const e of events) ids.add(typeof e === "string" ? e : e.id);
      try {
        storage.setItem(key(), JSON.stringify([...ids].slice(-10000)));
      } catch {}
    },
    count(events) {
      return [...events].filter((e) => !ids.has(e.id)).length;
    },
  };
}
