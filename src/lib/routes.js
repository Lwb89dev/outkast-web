import * as nip19 from "nostr-tools/nip19";
const pages = new Set([
  "global",
  "wot",
  "trending",
  "me",
  "articles",
  "polls",
  "communities",
  "following",
  "discover",
  "notifications",
  "messages",
  "bookmarks",
  "nwc",
  "settings",
  "relays",
]);
export function parseRoute(hash) {
  const [page, id] = hash.replace(/^#\/?/, "").split("/");
  if (
    (page === "profile" || page === "thread") &&
    /^[a-f0-9]{64}$/.test(id || "")
  )
    return { page, id };
  if (page === "poll" && /^[a-f0-9]{64}$/.test(id || "")) return { page, id };
  if ((page === "article" || page === "community") && id) {
    try {
      const d = nip19.decode(id);
      if (
        d.type === "naddr" &&
        d.data.kind === (page === "article" ? 30023 : 34550)
      )
        return { page, id };
    } catch {}
  }
  return { page: pages.has(page) ? page : "global" };
}
export function routeHash(page, id) {
  return "#/" + page + (id ? "/" + id : "");
}
