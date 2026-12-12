import { BoundedSet } from "../lib/bounded-collections.js";
// Each relay owns its cursor; inclusive boundaries avoid dropping equal timestamps.
export function createPager({
  pool,
  getRelays,
  filter,
  onEvent,
  pageSize = 100,
}) {
  let generation = 0;
  const states = new Map(),
    known = new BoundedSet(10000);
  return {
    remember(e) {
      known.add(e.id);
    },
    reset() {
      generation++;
      states.clear();
      known.clear();
    },
    async more() {
      const token = generation,
        received = [],
        failures = [];
      await Promise.all(
        [...new Set(getRelays())].map(async (url) => {
          let state = states.get(url);
          if (!state) {
            state = { until: undefined, limit: pageSize, done: false };
            states.set(url, state);
          }
          if (state.done) return;
          try {
            for (let round = 0; round < 4; round++) {
              const page = await pool.querySync([url], {
                ...filter,
                limit: state.limit,
                ...(state.until === undefined ? {} : { until: state.until }),
              });
              if (token !== generation) return;
              let added = 0;
              for (const e of page)
                if (!known.has(e.id)) {
                  known.add(e.id);
                  received.push(e);
                  onEvent(e);
                  added++;
                }
              if (
                pool.listConnectionStatus &&
                pool.listConnectionStatus().get(url) === false
              )
                throw new Error("Relay disconnesso.");
              if (!page.length) {
                state.done = true;
                break;
              }
              const oldest = Math.min(...page.map((e) => e.created_at));
              if (
                oldest === state.until &&
                !added &&
                page.length < state.limit
              ) {
                state.boundaryLimited = page.length >= pageSize;
                state.until = oldest - 1;
                state.limit = pageSize;
                continue;
              }
              if (oldest === state.until) {
                if (state.limit >= 10000)
                  throw new Error(
                    "Troppi eventi allo stesso timestamp: restringi il filtro.",
                  );
                state.limit = Math.min(state.limit * 2, 10000);
              } else {
                state.until = oldest;
                state.limit = pageSize;
              }
              if (added) break;
            }
          } catch (error) {
            failures.push({ url, error });
          }
        }),
      );
      return {
        events: received,
        failures,
        hasMore: [...states.values()].some((s) => !s.done),
        boundaryLimited: [...states.values()].some((s) => s.boundaryLimited),
      };
    },
  };
}
