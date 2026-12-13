import { publicNetworkUrl } from "../lib/safe-url.js";

// Custom emoji (NIP-30) used as reactions (NIP-25).
//   kind 10030  the person's own emoji list: `emoji` tags, plus `a` tags that point at shared packs
//   kind 30030  an emoji pack someone published (`d` name, `emoji` tags)
//   kind 7      the reaction: content ":shortcode:" and the `emoji` tag that says which picture that is
export const EMOJI_LIST_KIND = 10030;
export const EMOJI_PACK_KIND = 30030;
export function builtinEmojiPath(url) {
  const match = /^https:\/\/outkast\.app(\/emoji\/outkast\/[a-f0-9-]+\.png)$/.exec(url || "");
  return match?.[1] || null;
}
const SHORTCODE = /^[A-Za-z0-9_-]{1,64}$/;
const PACK = /^30030:[a-f0-9]{64}:.+$/;
export const MAX_EMOJI = 400;
const MAX_PACKS = 12;

export const isShortcode = (value) => typeof value === "string" && SHORTCODE.test(value);
/** A name people can type: letters, digits and underscore (the NIP-30 rule), at most 32 characters. */
export const isNewShortcode = (value) => /^[A-Za-z0-9_]{1,32}$/.test(String(value));

/** The usable emoji among some tags: a valid shortcode and a public https picture, first one wins per shortcode. */
export function parseEmojiTags(tags) {
  const seen = new Set(),
    out = [];
  for (const tag of Array.isArray(tags) ? tags : []) {
    if (!Array.isArray(tag) || tag[0] !== "emoji" || !isShortcode(tag[1]) || seen.has(tag[1])) continue;
    const url = publicNetworkUrl(typeof tag[2] === "string" ? tag[2].trim() : "");
    if (!url) continue;
    seen.add(tag[1]);
    out.push({ shortcode: tag[1], url });
    if (out.length >= MAX_EMOJI) break;
  }
  return out;
}

export const packAddresses = (tags) =>
  [...new Set((Array.isArray(tags) ? tags : []).filter((t) => Array.isArray(t) && t[0] === "a" && PACK.test(t[1] || "")).map((t) => t[1]))].slice(0, MAX_PACKS);

/** The picture a reaction stands for, when it is a custom emoji whose tag really names that shortcode. */
export function emojiOfReaction(event) {
  const match = /^:([A-Za-z0-9_-]{1,64}):$/.exec(String(event?.content ?? ""));
  if (!match || event.kind !== 7) return null;
  return parseEmojiTags(event.tags).find((emoji) => emoji.shortcode === match[1]) || null;
}

/** The kind-7 tags for reacting to `note` with `emoji`. */
export const reactionTags = (note, emoji) => [
  ["e", note.id],
  ["p", note.pubkey],
  ["k", String(note.kind)],
  ["emoji", emoji.shortcode, emoji.url],
];
export const reactionContent = (emoji) => `:${emoji.shortcode}:`;

/**
 * The new version of the emoji list: everything already in it (other emoji, pack links, anything a different app
 * put there) stays, and `add` is set or `remove` is dropped.
 */
export function emojiListTemplate(existing, { add = null, remove = null } = {}) {
  let tags = (existing?.tags || []).map((t) => [...t]);
  if (add) {
    tags = tags.filter((t) => !(t[0] === "emoji" && t[1] === add.shortcode));
    tags.push(["emoji", add.shortcode, add.url]);
  }
  if (remove) tags = tags.filter((t) => !(t[0] === "emoji" && t[1] === remove));
  return { kind: EMOJI_LIST_KIND, tags, content: existing?.content || "" };
}
