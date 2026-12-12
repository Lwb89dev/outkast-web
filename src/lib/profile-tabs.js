import { parentId } from "../services/thread.js";

// What a person's profile can show, and how each piece of content is sorted into its tab.
export const PROFILE_TABS = Object.freeze([
  ["notes", "Note"],
  ["replies", "Risposte"],
  ["reposts", "Repost"],
  ["media", "Media"],
  ["articles", "Articoli"],
]);
export const PROFILE_TAB_IDS = PROFILE_TABS.map(([id]) => id);
export const isProfileTab = (id) => PROFILE_TAB_IDS.includes(id);

const MEDIA_URL = /https?:\/\/[^\s<>"']+\.(?:png|jpe?g|gif|webp|avif|mp4|webm|m4v|mov|mp3|ogg|wav)(?:[?#][^\s<>"']*)?/i;
const MEDIA_TYPE = /^(?:image|video|audio)\//;
const HEX = /^[a-f0-9]{64}$/;

/** A note carries media when it declares an attachment (`imeta`) or links straight to an image, video or audio file. */
export function hasMedia(event) {
  if (!event || event.kind !== 1) return false;
  for (const tag of event.tags || []) {
    if (tag[0] !== "imeta") continue;
    const mime = tag.find((value) => typeof value === "string" && value.startsWith("m "))?.slice(2);
    if (mime ? MEDIA_TYPE.test(mime) : tag.some((value) => typeof value === "string" && value.startsWith("url "))) return true;
  }
  return MEDIA_URL.test(String(event.content || ""));
}

export const isReply = (event) => event?.kind === 1 && !!parentId(event);

/** Does `event` (a note already in memory) belong on `tab` of the profile of `key`? Articles have their own list. */
export function belongsToProfileTab(event, tab, { key, reposts = new Map() }) {
  if (tab === "reposts") return reposts.has(event.id);
  if (event.pubkey !== key) return false;
  if (tab === "notes") return (event.kind === 1 && !isReply(event)) || event.kind === 1068;
  if (tab === "replies") return isReply(event);
  if (tab === "media") return hasMedia(event);
  return false;
}

/** A repost (kind 6, or 16 for anything that is not a short note): the id it points to, and the embedded copy if it has one. */
export function repostTarget(event) {
  if (!event || (event.kind !== 6 && event.kind !== 16)) return null;
  const id = [...(event.tags || [])].reverse().find((t) => t[0] === "e" && HEX.test(t[1]))?.[1];
  if (!id) return null;
  let embedded = null;
  try {
    const parsed = JSON.parse(event.content);
    if (parsed && typeof parsed === "object" && parsed.id === id && typeof parsed.pubkey === "string") embedded = parsed;
  } catch {}
  return { id, embedded };
}

/** The fields an article card needs. */
export function articleSummary(event) {
  const tag = (name) => event.tags.find((t) => t[0] === name)?.[1] || "";
  return {
    identifier: tag("d"),
    title: tag("title") || "Articolo",
    summary: tag("summary"),
    image: tag("image"),
    publishedAt: Number(tag("published_at")) || event.created_at,
  };
}

/** The newest version of each article (an article is addressed by author + kind + d), newest first. */
export function latestArticles(events) {
  const latest = new Map();
  for (const event of events) {
    if (event.kind !== 30023) continue;
    const key = event.pubkey + ":" + (event.tags.find((t) => t[0] === "d")?.[1] || "");
    const held = latest.get(key);
    if (!held || event.created_at > held.created_at) latest.set(key, event);
  }
  return [...latest.values()].sort((a, b) => b.created_at - a.created_at);
}
