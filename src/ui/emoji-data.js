import catalog from "./emoji-catalog.json" with { type: "json" };
export const EMOJI_VERSION = catalog.version;
export const EMOJI_GROUPS = Object.freeze(catalog.groups);
export const emojiName = (emoji) => catalog.names[emoji] || emoji;
export const EMOJI_COUNT = Object.keys(catalog.names).length;
const aliases = { sorriso: "smil", felice: "grin", triste: "sad", pianto: "cry", lacrime: "tear", amore: "heart", cuore: "heart", bacio: "kiss", occhi: "eye", arrabbiato: "angry", gatto: "cat", cane: "dog", mano: "hand", pollice: "thumb", bandiera: "flag", italia: "italy", fuoco: "fire", sole: "sun", luna: "moon", cibo: "food", risata: "laugh", occhiolino: "wink" };
export function filterEmoji(items, query = "", tone = "all") {
  const words = query.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().split(/\s+/).filter(Boolean).map((w) => aliases[w] || w);
  return items.filter((emoji) => {
    const modifiers = [...emoji].map((c) => c.codePointAt(0)).filter((n) => n >= 0x1f3fb && n <= 0x1f3ff);
    if (tone === "base" && modifiers.length) return false;
    if (tone !== "all" && tone !== "base" && !modifiers.includes(0x1f3fa + Number(tone))) return false;
    const name = emojiName(emoji).toLowerCase();
    return words.every((word) => name.includes(word) || emoji.includes(word));
  });
}

export const RECENT_EMOJI_KEY = "outkast-recent-emoji";
const MAX_RECENT = 16;
const ALL = new Set(EMOJI_GROUPS.flatMap((group) => group.items));

export function recentEmoji(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage.getItem(RECENT_EMOJI_KEY));
    return (Array.isArray(list) ? list : []).filter((e) => ALL.has(e)).slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}
export function rememberEmoji(emoji, storage = globalThis.localStorage) {
  if (!ALL.has(emoji)) return recentEmoji(storage);
  const next = [emoji, ...recentEmoji(storage).filter((e) => e !== emoji)].slice(0, MAX_RECENT);
  try {
    storage.setItem(RECENT_EMOJI_KEY, JSON.stringify(next));
  } catch {}
  return next;
}
