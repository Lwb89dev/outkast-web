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
  signature: "",
  firstAt: 0,
  changedAt: 0,
  frozenAt: 0, // seconds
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
  const lowest = (list) => list.reduce((m, c) => Math.min(m, c.created_at), Infinity);
  const waiting = (v, candidates, limit, identity) => {
    let n = 0;
    for (const c of candidates.slice(0, limit))
      if (!v.shown.has(c.id) && !own(identity, c) && c.created_at >= v.floor) n++;
    return n;
  };

  return {
    // Back to "loading" (a different account, a filter the person just changed). No key: every view.
    reset(key) {
      if (key === undefined) views.clear();
      else views.delete(key);
    },
    // The person asked for the latest: the next draw becomes the new frozen list immediately.
    refresh(key) {
      views.set(key, newView(true));
    },
    isFrozen: (key) => views.get(key)?.phase === "frozen",
    // Relays reported the stored history: once arrivals also go quiet, the first screenful is complete.
    endOfStoredEvents() {
      storedAt = now();
    },
    // Returns the notes to render, in order, and how many are waiting behind the pill.
    update(key, candidates, { limit = 40, identity = null } = {}) {
      const v = view(key);
      if (v.phase === "loading") {
        const list = candidates.slice(0, limit);
        const signature = list.map((c) => c.id).join(",");
        const t = now();
        if (signature !== v.signature) {
          v.signature = signature;
          v.changedAt = t;
        }
        v.order = list.map((c) => c.id);
        v.shown = new Set(v.order);
        v.floor = lowest(list);
        // Never freeze an empty list: it would hide everything that arrives afterwards.
        if (list.length) {
          if (!v.firstAt) v.firstAt = t;
          const quiet = storedAt && t - Math.max(storedAt, v.changedAt) >= quietMs;
          if (v.instant || quiet || t - v.firstAt >= settleMs) {
            v.phase = "frozen";
            v.frozenAt = Math.floor(t / 1000);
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
        pending: waiting(v, candidates, limit, identity),
        phase: "frozen",
      };
    },
    // Older notes the person explicitly asked for ("load more") join the end of the list.
    append(key, notes) {
      const v = views.get(key);
      if (!v || v.phase !== "frozen") return;
      for (const c of notes)
        if (!v.shown.has(c.id)) {
          v.shown.add(c.id);
          v.order.push(c.id);
          v.floor = Math.min(v.floor, c.created_at);
        }
    },
    // How many notes would appear if the person refreshed now (0 while the list is still loading).
    pending(key, candidates, { limit = 40, identity = null } = {}) {
      const v = views.get(key);
      return v?.phase === "frozen" ? waiting(v, candidates, limit, identity) : 0;
    },
  };
}
