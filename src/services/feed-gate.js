// A timeline that holds still while it is being read.
//
// Relays keep delivering notes. If every arrival re-sorted the list, whatever someone is reading would
// slide away under their eyes. The gate splits a timeline's life into two phases:
//
//   loading  – the first screenful settles: notes appear as they arrive.
//   frozen   – the list is fixed. Anything that arrives afterwards is only counted ("pending"); it joins
//              the list when the person asks (tap Home / the "new notes" pill), never on its own.
//
// The gate only decides which notes are on screen and in which order. Ranking and filtering stay with the
// caller, which hands over its current candidates (Nostr events, best first, already filtered) each draw.

const newView = (instant = false) => ({
  phase: "loading",
  instant, // a deliberate refresh: the list is already complete, freeze it at once
  order: [],
  shown: new Set(),
  pendingIds: new Set(), // once a new arrival qualifies as pending, keep counting it until refreshed or removed
  signature: "",
  firstAt: 0,
  changedAt: 0,
  frozenAt: 0, // seconds
  topLimit: 40, // screenful size when frozen; pending counts arrivals entering this top window
  floor: Infinity, // created_at of the oldest note on screen: nothing older counts as "new"
});

export function createFeedGate({ settleMs = 3500, quietMs = 700, now = () => Date.now() } = {}) {
  const views = new Map();
  let storedAt = 0; // when the relays said the stored history is complete
  const view = (key) => {
    if (!views.has(key)) views.set(key, newView());
    return views.get(key);
  };
  const own = (identity, c) => !!identity && c.pubkey === identity;
  // The list a keepOrder refresh shows: arrivals in front (the very ones the pill counted), then what was there.
  const carry = ({ order, shown, floor, pendingIds }, candidates, limit) => {
    const byId = new Map(candidates.map((c) => [c.id, c]));
    const arrivals = candidates
      .filter((c, i) => !shown.has(c.id) && (pendingIds?.has(c.id) || (i < limit && c.created_at >= floor)))
      .sort((a, b) => b.created_at - a.created_at);
    const kept = order.filter((id) => byId.has(id)).map((id) => byId.get(id));
    return { list: [...arrivals, ...kept].slice(0, limit), seen: shown };
  };
  const lowest = (list) => list.reduce((m, c) => Math.min(m, c.created_at), Infinity);
  const waiting = (v, candidates, limit, identity) => {
    const allowed = new Set(candidates.map((c) => c.id));
    for (const id of v.pendingIds)
      if (!allowed.has(id) || v.shown.has(id)) v.pendingIds.delete(id);
    for (const c of candidates.slice(0, limit))
      if (!v.shown.has(c.id) && !own(identity, c) && c.created_at >= v.floor)
        v.pendingIds.add(c.id);
    return v.pendingIds.size;
  };

  return {
    // Back to "loading" (a different account, a filter the person just changed). No key: every view.
    reset(key) {
      if (key === undefined) views.clear();
      else views.delete(key);
    },
    // The person asked for the latest: the next draw becomes the new frozen list immediately.
    //
    // keepOrder: for a ranked timeline ("Per te") a fresh arrival may rank far below the notes already on
    // screen, so re-ranking would answer "2 new notes" with a list whose top has not changed. Instead the
    // arrivals go in front, newest first, and everything the person already has keeps its place.
    // Leave it off where the ranking itself is the point (Trending).
    refresh(key, { keepOrder = false } = {}) {
      const before = views.get(key);
      const next = newView(true);
      if (keepOrder && before?.phase === "frozen")
        next.carry = {
          order: before.order.slice(),
          shown: new Set(before.shown),
          floor: before.floor,
          pendingIds: new Set(before.pendingIds),
        };
      views.set(key, next);
    },
    isFrozen: (key) => views.get(key)?.phase === "frozen",
    // Lock a non-empty loading list immediately (e.g. as soon as the person starts scrolling).
    freeze(key) {
      const v = views.get(key);
      if (!v || v.phase !== "loading" || !v.order.length) return false;
      v.phase = "frozen";
      delete v.carry;
      v.frozenAt = Math.floor(now() / 1000);
      v.topLimit = v.order.length;
      return true;
    },
    isPinned(id) {
      for (const v of views.values()) if (v.shown.has(id)) return true;
      return false;
    },
    // Relays reported the stored history: once arrivals also go quiet, the first screenful is complete.
    endOfStoredEvents() {
      storedAt = now();
    },
    // Returns the notes to render, in order, and how many are waiting behind the pill.
    update(key, candidates, { limit = 40, identity = null } = {}) {
      const v = view(key);
      if (v.phase === "loading") {
        const carried = v.carry ? carry(v.carry, candidates, limit) : null;
        const list = carried ? carried.list : candidates.slice(0, limit);
        const signature = list.map((c) => c.id).join(",");
        const t = now();
        if (signature !== v.signature) {
          v.signature = signature;
          v.changedAt = t;
        }
        v.order = list.map((c) => c.id);
        // What the limit trimmed was already seen: it must not come back as "new".
        v.shown = carried ? new Set([...carried.seen, ...v.order]) : new Set(v.order);
        v.floor = lowest(list);
        // Never freeze an empty list: it would hide everything that arrives afterwards.
        if (list.length) {
          if (!v.firstAt) v.firstAt = t;
          const quiet = storedAt && t - Math.max(storedAt, v.changedAt) >= quietMs;
          if (v.instant || quiet || t - v.firstAt >= settleMs) {
            v.phase = "frozen";
            delete v.carry;
            v.frozenAt = Math.floor(t / 1000);
            v.topLimit = limit;
          }
        }
        return { notes: list, pending: 0, phase: v.phase };
      }
      // Keep what was shown, in the same order; drop only what is no longer allowed at all
      // (deleted, muted, blocked: the caller leaves those out of `candidates`).
      const byId = new Map(candidates.map((c) => [c.id, c]));
      // The person's own fresh notes (a post, a reply) are never held back.
      const mine = candidates.filter(
        (c) => !v.shown.has(c.id) && own(identity, c) && c.created_at >= v.frozenAt - 60,
      );
      for (const c of mine) v.shown.add(c.id);
      v.order = [...mine.map((c) => c.id), ...v.order.filter((id) => byId.has(id))];
      return {
        notes: v.order.map((id) => byId.get(id)),
        pending: waiting(v, candidates, Math.min(limit, v.topLimit), identity),
        phase: "frozen",
      };
    },
    // Older notes loaded via pagination join the end of the list without lowering `floor`
    // (lowering `floor` would make other old notes count as "new" in the top pill).
    append(key, notes) {
      const v = views.get(key);
      if (!v || v.phase !== "frozen") return 0;
      let added = 0;
      for (const c of notes)
        if (!v.shown.has(c.id)) {
          v.shown.add(c.id);
          v.order.push(c.id);
          added++;
        }
      return added;
    },
    // Pull the next batch of already-known older/lower-ranked notes below the fold,
    // without swallowing live arrivals that belong behind the "new notes" pill.
    more(key, candidates, count = 40) {
      const v = views.get(key);
      if (!v || v.phase !== "frozen") return [];
      const picked = [];
      for (let i = 0; i < candidates.length && picked.length < count; i++) {
        const c = candidates[i];
        if (v.shown.has(c.id) || v.pendingIds.has(c.id)) continue;
        if (i < v.topLimit && c.created_at >= v.floor) continue;
        if (c.created_at > v.frozenAt) continue;
        v.shown.add(c.id);
        v.order.push(c.id);
        picked.push(c);
      }
      return picked;
    },
    // How many notes would appear if the person refreshed now (0 while the list is still loading).
    pending(key, candidates, { limit = 40, identity = null } = {}) {
      const v = views.get(key);
      return v?.phase === "frozen" ? waiting(v, candidates, Math.min(limit, v.topLimit), identity) : 0;
    },
  };
}
