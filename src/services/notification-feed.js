// What the notification stream asks relays for. A relay applies `limit` to each filter on its own, so every kind
// gets its own filter and budget: one filter for every kind with a single limit let the most frequent kind
// (reactions) fill the whole page and pushed replies, mentions and zaps out of the first load.
export const NOTIFICATION_KINDS = Object.freeze([1, 6, 7, 1111, 4550, 9735]);
const BUDGETS = Object.freeze([
  { kinds: [1], limit: 300 }, // replies and mentions: what people most want to see
  { kinds: [1111], limit: 100 },
  { kinds: [6], limit: 100 },
  { kinds: [7], limit: 200 },
  { kinds: [9735], limit: 200 },
  { kinds: [4550], limit: 50 },
]);
// The live stream sends these filters together, as one REQ per relay (see boundedPool in relay-policy.js).
// Quotes of the person's recent notes: clients that quote with a `q` tag do not always p-tag the quoted author.
export const QUOTE_LOOKBACK = 60;
// The person's own notes looked up at sign-in: the newest QUOTE_LOOKBACK feed the quote filter, and all of them
// tell a reply to one of the person's notes from a reply that only inherited their p tag in someone else's thread.
export const OWN_NOTES_LOOKUP = 200;
// Zap receipts are published where the zapper's wallet chooses, often not on the recipient's relays: they are also
// asked here, for kind 9735 only. Picked by measurement on a real account (December 2026): primal held 28 of its 30
// receipts from the last month, nostr.oxtr.dev older ones; wellorder and mostr, which nostrich lists, did not connect.
export const ZAP_RELAYS = Object.freeze(["wss://relay.primal.net", "wss://nostr.oxtr.dev"]);
// Many people publish only to the big relays, not to the recipient's read relays (NIP-65 inbox): on the same
// account, seven of the eight newest notifications were on relay.primal.net, which is not in its relay list.
// Every notification kind is also asked of these, one REQ each; nostrich reads only the NIP-65 list.
export const NOTIFICATION_RELAYS = Object.freeze(["wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net"]);
// Relays outside the person's own list that a notification stream adds, for all kinds and for zaps only.
export function notificationExtras(own) {
  const mine = new Set(own.map((url) => String(url).replace(/\/+$/, "")));
  const all = NOTIFICATION_RELAYS.filter((url) => !mine.has(url));
  const zaps = ZAP_RELAYS.filter((url) => !mine.has(url) && !all.includes(url));
  return { all, zaps };
}

export function notificationFilters(identity, ownNoteIds = []) {
  const filters = BUDGETS.map(({ kinds, limit }) => ({ kinds, "#p": [identity], limit }));
  const ids = [...new Set(ownNoteIds)].filter((id) => /^[a-f0-9]{64}$/.test(id)).slice(0, QUOTE_LOOKBACK);
  if (ids.length) filters.push({ kinds: [1, 1111], "#q": ids, limit: 100 });
  return filters;
}

function matches(filter, event) {
  if (filter.kinds && !filter.kinds.includes(event.kind)) return false;
  for (const key in filter) {
    if (key[0] !== "#" || !Array.isArray(filter[key])) continue;
    const name = key.slice(1), values = filter[key];
    if (!event.tags?.some((t) => t[0] === name && values.includes(t[1]))) return false;
  }
  return true;
}

/**
 * The oldest timestamp down to which `filter` is known to be complete, from the events received for it at or below
 * `below`. A relay that filled the limit returned its `limit` newest events, all at or after its own oldest one; the
 * union of every relay then holds at least `limit` events from that point on, so the union's `limit`-th newest event
 * is never older than any such relay's oldest. Fewer than `limit` events means no relay filled it: complete (0).
 */
export function filterHorizon(filter, events, below = Infinity) {
  const limit = filter.limit || 100;
  const times = [];
  for (const e of events) if (e.created_at <= below && matches(filter, e)) times.push(e.created_at);
  if (times.length < limit) return 0;
  times.sort((a, b) => b - a);
  return times[limit - 1];
}

/**
 * Per-kind budgets make each kind reach a different depth in time: 200 reactions may cover a day, 300 mentions
 * months. Shown together, that is a list with holes, where a "load older" page lands in the middle. This window
 * shows only what is complete for every kind in view: events at or after the newest of their filters' horizons.
 * "Load older" moves each filter's horizon back with its own `until` cursor, so the list only ever grows downwards.
 */
export function createNotificationWindow({ pool, getRelays, filters: initial = [], onEvent = () => {} }) {
  let filters = [...initial], generation = 0, version = 0, cached = null;
  const seen = new Map(), fixed = new Map();
  const live = () => {
    if (cached?.version !== version) {
      cached = { version, values: new Map() };
      const all = [...seen.values()];
      for (const f of filters) if (!fixed.has(f)) cached.values.set(f, filterHorizon(f, all));
    }
    return cached.values;
  };
  const horizonOf = (f) => (fixed.has(f) ? fixed.get(f) : live().get(f) ?? 0);
  const inScope = (f, kinds) => !kinds?.length || f.kinds?.some((k) => kinds.includes(k));
  return {
    /** Every event a relay sent for these filters, the person's own ones included: they count towards the limits. */
    remember(event) {
      if (!event?.id || seen.has(event.id)) return false;
      seen.set(event.id, { id: event.id, kind: event.kind, created_at: event.created_at, tags: event.tags });
      version++;
      return true;
    },
    addFilter(filter) {
      if (!filters.includes(filter)) filters.push(filter);
      version++;
    },
    /** Freezes the horizon once a filter's history has arrived (EOSE): later live events must not move it. */
    settle(only = filters) {
      const values = live();
      for (const f of only) if (filters.includes(f) && !fixed.has(f)) fixed.set(f, values.get(f) ?? 0);
    },
    settled: () => filters.every((f) => fixed.has(f)),
    /** Events older than this are hidden: some kind in view may still be missing there. */
    horizon(kinds) {
      let h = 0;
      for (const f of filters) if (inScope(f, kinds)) h = Math.max(h, horizonOf(f));
      return h;
    },
    reset() {
      generation++;
      seen.clear();
      fixed.clear();
      version++;
    },
    async more(kinds) {
      this.settle();
      const token = generation;
      const scope = filters.filter((f) => inScope(f, kinds) && fixed.get(f) > 0);
      const received = [], failures = [];
      if (!scope.length) return { events: received, failures, hasMore: false };
      const until = new Map(scope.map((f) => [f, fixed.get(f)]));
      await Promise.all(
        [...new Set(getRelays())].map(async (url) => {
          try {
            // Two filters at a time: each one is a REQ, and relays cap concurrent subscriptions.
            for (let i = 0; i < scope.length; i += 2) {
              const pages = await Promise.all(
                scope.slice(i, i + 2).map((f) => pool.querySync([url], { ...f, limit: f.limit || 100, until: until.get(f) })),
              );
              if (token !== generation) return;
              for (const e of pages.flat())
                if (this.remember(e)) {
                  received.push(e);
                  onEvent(e);
                }
            }
            if (pool.listConnectionStatus?.().get(url) === false) throw new Error("Relay disconnesso.");
          } catch (error) {
            failures.push({ url, error });
          }
        }),
      );
      if (token !== generation) return { events: [], failures, hasMore: false };
      const all = [...seen.values()];
      for (const f of scope) {
        const below = until.get(f);
        const next = filterHorizon(f, all, below);
        // `limit` events sharing the very same second: step past it rather than ask for the same page forever.
        fixed.set(f, next >= below ? below - 1 : next);
      }
      version++;
      return { events: received, failures, hasMore: scope.some((f) => fixed.get(f) > 0) };
    },
  };
}
