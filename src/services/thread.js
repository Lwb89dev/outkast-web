export function parentId(event) {
  const refs =
    event?.tags.filter((t) => t[0] === "e" && /^[a-f0-9]{64}$/.test(t[1])) ||
    [];
  return (
    refs.find((t) => t[3] === "reply")?.[1] ||
    refs.find((t) => t[3] === "root")?.[1] ||
    refs.filter((t) => !t[3]).at(-1)?.[1] ||
    null
  );
}
export function rootId(event) {
  return (
    event?.tags.find(
      (t) => t[0] === "e" && t[3] === "root" && /^[a-f0-9]{64}$/.test(t[1]),
    )?.[1] || null
  );
}
// Ancestor context followed by the selected note's reply branches. Build the
// adjacency index once, including legacy NIP-10 events with no root marker.
export function threadLayout(events, focusId) {
  const map = new Map(events.map((e) => [e.id, e])),
    children = new Map();
  for (const e of map.values()) {
    const direct = parentId(e);
    if (!direct || direct === e.id) continue;
    let parent = direct,
      missingParent = null;
    // If an intermediate parent wasn't returned by relays, keep the reply attached to its known root
    // instead of dropping the whole sub-branch silently.
    if (!map.has(direct)) {
      const root = rootId(e);
      if (root && root !== e.id && map.has(root)) {
        parent = root;
        missingParent = direct;
      }
    }
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push({ event: e, missingParent });
  }
  for (const list of children.values())
    list.sort(
      (a, b) =>
        a.event.created_at - b.event.created_at ||
        a.event.id.localeCompare(b.event.id),
    );
  const ancestors = [],
    seen = new Set();
  let id = focusId;
  while (id && !seen.has(id) && ancestors.length < 64) {
    seen.add(id);
    const e = map.get(id);
    if (!e) break;
    ancestors.unshift(e);
    id = parentId(e);
  }
  const rows = ancestors.map((event) => ({
    event,
    parent: parentId(event),
    depth: 0,
    relation: event.id === focusId ? "selected" : "ancestor",
    missingParent: null,
  }));
  const visit = (parent, depth) => {
    if (depth > 32 || rows.length >= 1000) return;
    for (const { event, missingParent } of children.get(parent) || []) {
      if (seen.has(event.id)) continue;
      seen.add(event.id);
      rows.push({ event, parent, depth, relation: "reply", missingParent });
      visit(event.id, depth + 1);
    }
  };
  visit(focusId, 1);
  return rows;
}
export const threadOrder = (events, focusId) =>
  threadLayout(events, focusId).map((row) => row.event);
export function createThreadLoader({
  pool,
  getRelays,
  receive,
  getEvent = () => null,
  onChange = () => {},
}) {
  let generation = 0,
    timer = null,
    limited = false;
  const subs = new Map();
  const ids = new Set(),
    missing = new Set();
  function refresh(token) {
    if (token !== generation) return;
    const values = [...ids],
      desired = new Map();
    for (let i = 0; i < values.length; i += 100) {
      const chunk = values.slice(i, i + 100);
      desired.set(chunk.join(","), chunk);
    }
    for (const [key, sub] of subs)
      if (!desired.has(key)) {
        sub.close();
        subs.delete(key);
      }
    for (const [key, refs] of desired)
      if (!subs.has(key)) {
        subs.set(key, { close() {} });
        const sub = pool.subscribeMany(
          getRelays(),
          { kinds: [1], "#e": refs, limit: 300 },
          {
            onevent: (e) => {
              if (
                token !== generation ||
                e.kind !== 1 ||
                (!ids.has(parentId(e)) && !ids.has(rootId(e)))
              )
                return;
              if (ids.size >= 1000 && !ids.has(e.id)) {
                limited = true;
                onChange();
                return;
              }
              const fresh = !ids.has(e.id);
              ids.add(e.id);
              receive(e);
              if (fresh) {
                onChange();
                schedule(token);
              }
            },
          },
        );
        if (token === generation) subs.set(key, sub);
        else sub.close();
      }
  }
  function schedule(token) {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      refresh(token);
    }, 250);
    timer.unref?.();
  }
  return {
    get limited() {
      return limited;
    },
    remember(event) {
      if (
        !ids.size ||
        ids.has(event.id) ||
        (!ids.has(parentId(event)) && !ids.has(rootId(event)))
      )
        return;
      if (ids.size >= 1000) {
        limited = true;
        return;
      }
      ids.add(event.id);
      schedule(generation);
    },
    ids,
    missing,
    stop() {
      generation++;
      clearTimeout(timer);
      timer = null;
      limited = false;
      for (const sub of subs.values()) sub.close();
      subs.clear();
      ids.clear();
      missing.clear();
    },
    async open(focus) {
      this.stop();
      const token = generation;
      let id = focus,
        depth = 0,
        root = focus;
      const seen = new Set();
      while (id && !seen.has(id) && depth++ < 64) {
        seen.add(id);
        const cached = getEvent(id);
        const events = cached
          ? [cached]
          : await pool.querySync(getRelays(), {
              kinds: [1],
              ids: [id],
              limit: 1,
            });
        if (token !== generation) return;
        const event = events[0];
        ids.add(id);
        if (!event) {
          missing.add(id);
          break;
        }
        receive(event);
        root = rootId(event) || event.id;
        id = parentId(event);
      }
      if (token !== generation) return;
      ids.add(root);
      refresh(token);
      onChange();
    },
    async more(until) {
      const token = generation;
      const values = [...ids];
      const pages = await Promise.all(
        Array.from({ length: Math.ceil(values.length / 100) }, (_, i) =>
          pool.querySync(getRelays(), {
            kinds: [1],
            "#e": values.slice(i * 100, i * 100 + 100),
            until,
            limit: 300,
          }),
        ),
      );
      const events = pages.flat();
      if (token !== generation) return { fetched: 0, added: 0, oldest: null };
      let added = 0,
        oldest = Infinity;
      for (const e of events) {
        if (e.created_at < oldest) oldest = e.created_at;
        if (ids.size >= 1000 && !ids.has(e.id)) {
          limited = true;
          break;
        }
        if (!ids.has(e.id)) added++;
        ids.add(e.id);
        receive(e);
      }
      schedule(token);
      onChange();
      return {
        fetched: events.length,
        added,
        oldest: Number.isFinite(oldest) ? oldest : null,
      };
    },
  };
}
