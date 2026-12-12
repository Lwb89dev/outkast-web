// GIF search for the composer, modelled on the OUTKAST Android app: nostr.build's index first, then GIFverse.
//
// gifs.nostr.build only answers clients it has registered (by Origin for web clients). An unregistered
// origin gets 403 `client_not_registered`, and then the picker uses GIFverse, which needs no key and answers
// browsers (CORS *). Nothing here ever uploads a GIF again: a result is only a link to a file that already
// lives on a public Nostr media host, so the note carries that URL as is.
import { publicNetworkUrl } from "../lib/safe-url.js";

const NOSTR_BUILD = "https://gifs.nostr.build/api/v1";
const GIFVERSE = "https://gifverse.net/api/v1";
const GIFVERSE_MEDIA = "https://gifverse.net/media";
export const GIF_TRENDING_QUERY = "gm";
export const GIF_TOPICS = ["gm", "lol", "bitcoin", "nostr", "wow", "party", "cat", "facepalm"];
const RESULT_LIMIT = 60;
const TIMEOUT_MS = 10000;
const MAX_QUERY = 200;

export const GIF_SOURCES = Object.freeze({
  "nostr.build": { label: "nostr.build", url: "https://nostr.build" },
  gifverse: { label: "GIFverse", url: "https://gifverse.net" },
});

export const normalizeGifQuery = (value) =>
  String(value || "").trim().replace(/\s+/g, " ").toLowerCase().slice(0, MAX_QUERY);

async function getJson(url, { fetchImpl, signal }) {
  const timeout = AbortSignal.timeout?.(TIMEOUT_MS);
  const merged = signal && timeout && AbortSignal.any ? AbortSignal.any([signal, timeout]) : signal || timeout;
  const response = await fetchImpl(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    headers: { accept: "application/json" },
    signal: merged,
  });
  if (!response.ok) {
    const error = new Error("GIF non disponibili (" + response.status + ").");
    error.status = response.status;
    error.body = response.status === 403 ? await response.text().catch(() => "") : "";
    throw error;
  }
  return response.json();
}

// A GIF is only ever linked from https hosts, never from an address a result invented.
const safe = (value) => {
  const url = publicNetworkUrl(String(value || ""));
  return url && url.startsWith("https://") ? url : "";
};

export function parseNostrBuild(body) {
  const items = Array.isArray(body?.items) ? body.items : [];
  return items
    .map((item) => {
      const preview = item?.previews?.w240 || item?.previews?.medium || {};
      const url = safe(item?.url);
      const thumb = safe(preview.animated) || safe(preview.still);
      const type = item?.format === "webp" ? "image/webp" : item?.format === "gif" ? "image/gif" : "";
      if (!url || !thumb || !type || !(item.width > 0) || !(item.height > 0)) return null;
      return {
        id: String(item.id || url).slice(0, 80),
        url,
        thumb,
        type,
        width: item.width,
        height: item.height,
        title: String(item.title || "").slice(0, 120),
      };
    })
    .filter(Boolean);
}

export function parseGifverse(body) {
  const items = Array.isArray(body?.results) ? body.results : [];
  return items
    .filter((item) => item && item.nsfw !== true && typeof item.i === "string" && /^[\w-]{3,40}$/.test(item.i))
    .map((item) => {
      const url = `${GIFVERSE_MEDIA}/${item.i}/original.gif`;
      return {
        id: item.i,
        url,
        thumb: url,
        type: "image/gif",
        width: item.w > 0 ? item.w : 220,
        height: item.h > 0 ? item.h : 160,
        title: String(item.ti || item.de || "").slice(0, 120),
      };
    });
}

export function createGifSearch({ fetchImpl = (...args) => globalThis.fetch(...args) } = {}) {
  // Once nostr.build has refused this origin there is no point asking again in this session.
  let nostrBuildRefused = false;
  async function fromNostrBuild(query, signal) {
    const q = new URLSearchParams({ q: query || GIF_TRENDING_QUERY, limit: String(RESULT_LIMIT), safe: "1" });
    return parseNostrBuild(await getJson(`${NOSTR_BUILD}/search?${q}`, { fetchImpl, signal }));
  }
  async function fromGifverse(query, signal) {
    const q = new URLSearchParams(query ? { q: query, sort: "relevant" } : { sort: "popular" });
    q.set("limit", "30");
    q.set("offset", "0");
    return parseGifverse(await getJson(`${GIFVERSE}/${query ? "search" : "trending"}?${q}`, { fetchImpl, signal }));
  }
  return {
    /** An empty query means "what is popular now". Resolves to `{ results, source }`. */
    async search(value = "", { signal } = {}) {
      const query = normalizeGifQuery(value);
      if (!nostrBuildRefused) {
        try {
          const results = await fromNostrBuild(query, signal);
          if (results.length) return { results, source: "nostr.build" };
        } catch (error) {
          if (error?.name === "AbortError" || signal?.aborted) throw error;
          if (error?.status === 403 || error?.status === 401) nostrBuildRefused = true;
        }
      }
      return { results: await fromGifverse(query, signal), source: "gifverse" };
    },
    get refused() {
      return nostrBuildRefused;
    },
  };
}
