import { createPager } from "./pager.js";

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

export function notificationFilters(identity, ownNoteIds = []) {
  const filters = BUDGETS.map(({ kinds, limit }) => ({ kinds, "#p": [identity], limit }));
  const ids = [...new Set(ownNoteIds)].filter((id) => /^[a-f0-9]{64}$/.test(id)).slice(0, QUOTE_LOOKBACK);
  if (ids.length) filters.push({ kinds: [1, 1111], "#q": ids, limit: 100 });
  return filters;
}

/** One pager per filter behind a single remember/reset/more, so "load older" walks every kind back in time. */
export function createNotificationPager({ pool, getRelays, filters, onEvent, createPagerImpl = createPager }) {
  const pagers = filters.map((filter) =>
    createPagerImpl({ pool, getRelays, filter: { ...filter, limit: undefined }, onEvent, pageSize: filter.limit || 100 }),
  );
  return {
    remember(event) {
      for (const pager of pagers) pager.remember(event);
    },
    reset() {
      for (const pager of pagers) pager.reset();
    },
    async more() {
      // Two filters at a time: each one is a REQ on every relay, and relays cap concurrent subscriptions.
      const results = [];
      for (let i = 0; i < pagers.length; i += 2)
        results.push(...(await Promise.all(pagers.slice(i, i + 2).map((pager) => pager.more()))));
      return {
        events: results.flatMap((r) => r.events),
        failures: results.flatMap((r) => r.failures),
        hasMore: results.some((r) => r.hasMore),
        boundaryLimited: results.some((r) => r.boundaryLimited),
      };
    },
  };
}
