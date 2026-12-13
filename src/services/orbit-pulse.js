// What Orbit reads from the relays to say what is going on: the last 24 hours of notes written by people in
// the web of trust, and the replies, reposts and likes those notes got.
//
// It is deliberately bounded. Notes are read for the people closest to you (everyone you follow, then the
// best-endorsed friends of friends); reactions are then read for exactly those notes, from anyone, and it is
// Orbit's own web-of-trust test (three levels) that decides which reactions count. Nothing here is published,
// and nothing is kept past the session.
export const PULSE_HOURS = 24;
const HOUR = 3600;

async function runLimited(tasks, limit) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, tasks.length) }, async () => {
      while (next < tasks.length) await tasks[next++]();
    }),
  );
}
const chunks = (list, size) => {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

export function createOrbitPulse({
  pool,
  getRelays,
  getAuthors,
  onChange = () => {},
  now = () => Date.now() / 1000,
  authorChunk = 80,
  maxAuthors = 400,
  idChunk = 5,
  maxNotes = 1200,
  maxCountedNotes = 120,
  maxReactions = 20000,
  concurrency = 3,
  minGapMs = 5 * 60 * 1000,
} = {}) {
  const notes = new Map();
  const reactions = new Map();
  let epoch = 0,
    loading = false,
    loadedAt = 0,
    changeTimer = 0;
  const changed = () => {
    if (changeTimer) return;
    changeTimer = setTimeout(() => {
      changeTimer = 0;
      onChange();
    }, 400);
  };

  async function load(mine) {
    const relays = getRelays();
    const since = Math.floor(now() - PULSE_HOURS * HOUR);
    const authors = [...new Set(getAuthors())].slice(0, maxAuthors);
    if (!authors.length || !relays.length) return;
    const alive = () => mine === epoch;
    for (const [id, event] of notes) if (event.created_at < since) notes.delete(id);
    for (const [id, event] of reactions) if (event.created_at < since) reactions.delete(id);

    await runLimited(
      chunks(authors, authorChunk).map((group) => async () => {
        if (!alive()) return;
        let page = [];
        try {
          page = await pool.querySync(relays, { kinds: [1], authors: group, since, limit: 300 });
        } catch {}
        if (!alive()) return;
        for (const e of page) if (e.kind === 1) notes.set(e.id, e);
        if (notes.size > maxNotes) {
          const keep = new Set([...notes.values()].sort((a, b) => b.created_at - a.created_at).slice(0, maxNotes).map((e) => e.id));
          for (const id of notes.keys()) if (!keep.has(id)) notes.delete(id);
        }
        changed();
      }),
      concurrency,
    );
    if (!alive()) return;

    // Reserve room for all three windows, so the freshest notes cannot starve
    // the day's candidates. At most two candidates per author in each band.
    const recent = [...notes.values()].sort((a, b) => b.created_at - a.created_at);
    const picked = new Set(), quota = Math.floor(maxCountedNotes / 3);
    for (const [min, max] of [[0, 1], [1, 4], [4, 24]]) {
      const byAuthor = new Map(); let count = 0;
      for (const note of recent) {
        const age = (now() - note.created_at) / HOUR;
        if (age < min || age > max || (byAuthor.get(note.pubkey) || 0) >= 2) continue;
        picked.add(note.id); byAuthor.set(note.pubkey, (byAuthor.get(note.pubkey) || 0) + 1);
        if (++count >= quota) break;
      }
    }
    for (const note of recent) { if (picked.size >= maxCountedNotes) break; picked.add(note.id); }
    const ids = [...picked].slice(0, maxCountedNotes);
    await runLimited(
      chunks(ids, idChunk).map((group) => async () => {
        if (!alive()) return;
        let page = [];
        try {
          page = await pool.querySync(relays, { kinds: [1, 5, 6, 7, 9735], "#e": group, since, limit: 500 });
        } catch {}
        if (!alive()) return;
        for (const e of page) if (reactions.size < maxReactions) reactions.set(e.id, e);
        changed();
      }),
      concurrency,
    );
    // Quotes use #q, independently of replies' #e; combining them would ask
    // for an intersection and silently lose nearly every quote.
    await runLimited(chunks(ids, idChunk).map((group) => async () => {
      if (!alive()) return;
      let page = [];
      try { page = await pool.querySync(relays, { kinds: [1], "#q": group, since, limit: 500 }); } catch {}
      if (!alive()) return;
      for (const event of page) if (reactions.size < maxReactions) reactions.set(event.id, event);
      changed();
    }), concurrency);
  }

  return {
    /** Starts (or, if it ran recently, skips) a read of the web's last 24 hours. */
    async start({ force = false } = {}) {
      if (loading) return;
      // An early visit before the account's follows arrive is not a cached empty chart.
      if (![...getAuthors()].length || !getRelays().length) return;
      if (!force && loadedAt && Date.now() - loadedAt < minGapMs) return;
      const mine = epoch;
      loading = true;
      changed();
      try {
        await load(mine);
      } finally {
        if (mine === epoch) {
          loading = false;
          loadedAt = Date.now();
          changed();
        }
      }
    },
    /** A different person, or the web changed under it: forget everything and start from scratch. */
    reset() {
      epoch++;
      notes.clear();
      reactions.clear();
      loading = false;
      loadedAt = 0;
      changed();
    },
    get loading() {
      return loading;
    },
    get loaded() {
      return loadedAt > 0;
    },
    notes: () => notes.values(),
    events: () => [...notes.values(), ...reactions.values()],
  };
}
