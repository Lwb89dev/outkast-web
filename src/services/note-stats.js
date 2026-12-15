import { verifyNostrEvent } from "../lib/event-verification.js";
import { deletedBy } from "./event-store.js";
export function summarizeInteractions(events, id) {
  const all = [...events],
    deletions = all.filter((e) => e.kind === 5),
    reactions = new Set(),
    reposts = new Set(),
    replies = new Set();
  for (const e of all) {
    if (e.kind === 5 || deletedBy(e, deletions)) continue;
    const refs = e.tags.filter((t) => t[0] === "e");
    if (refs.at(-1)?.[1] !== id) continue;
    if (e.kind === 7 && e.content !== "-") reactions.add(e.pubkey);
    else if (e.kind === 6) reposts.add(e.pubkey);
    else if (e.kind === 1) replies.add(e.id);
  }
  return {
    reactions: reactions.size,
    reposts: reposts.size,
    replies: replies.size,
  };
}
export function createNoteStats({ pool, getRelays, onChange, store }) {
  const events = new Map();
  let sub = null,
    key = "",
    revision = 0,
    indexed = "",
    byTarget = new Map();
  function lastEventRef(tags) {
    if (!Array.isArray(tags)) return null;
    for (let i = tags.length - 1; i >= 0; i--) {
      if (tags[i][0] === "e") return tags[i][1] || null;
    }
    return null;
  }
  function index() {
    const next =
      revision + ":" + (store ? store.deletionRevision ?? store.deletions.size : 0);
    if (next === indexed) return;
    indexed = next;
    byTarget = new Map();
    const deletions = store
      ? null
      : [...events.values()].filter((e) => e.kind === 5);
    for (const e of events.values()) {
      if (
        e.kind === 5 ||
        (store ? store.isDeleted(e) : deletedBy(e, deletions))
      )
        continue;
      const target = lastEventRef(e.tags);
      if (!target) continue;
      let row = byTarget.get(target);
      if (!row) {
        row = {
          reactions: new Set(),
          reposts: new Set(),
          replies: new Set(),
          events: [],
        };
        byTarget.set(target, row);
      }
      row.events.push(e);
      if (e.kind === 7 && e.content !== "-") row.reactions.add(e.pubkey);
      if (e.kind === 6) row.reposts.add(e.pubkey);
      if (e.kind === 1) row.replies.add(e.id);
    }
  }
  return {
    events,
    ingest(e) {
      if (events.has(e.id) || !verifyNostrEvent(e)) return;
      events.set(e.id, e);
      if (events.size > 6000) events.delete(events.keys().next().value);
      revision++;
      store?.put(e);
      onChange();
    },
    counts(id) {
      index();
      const row = byTarget.get(id);
      return {
        reactions: row?.reactions.size || 0,
        reposts: row?.reposts.size || 0,
        replies: row?.replies.size || 0,
      };
    },
    own(id, author, kind) {
      index();
      return [...(byTarget.get(id)?.events || [])].reverse()
        .filter(
          (e) =>
            e.pubkey === author &&
            e.kind === kind &&
            (kind !== 7 || e.content !== "-"),
        )
        .sort((a, b) => b.created_at - a.created_at);
    },
    watch(ids) {
      const next = [...ids].sort().join(",") + "@" + getRelays().join(",");
      if (next === key) return;
      key = next;
      sub?.close();
      if (ids.length) {
        const direct = pool.subscribeMany(
          getRelays(),
          { kinds: [1, 6, 7, 9735], "#e": ids, limit: 1000 },
          { onevent: (e) => this.ingest(e) },
        );
        const quotes = pool.subscribeMany(getRelays(), { kinds: [1], "#q": ids, limit: 500 }, { onevent: (e) => this.ingest(e) });
        sub = { close() { direct.close(); quotes.close(); } };
      }
    },
    close() {
      sub?.close();
      sub = null;
      key = "";
    },
  };
}
