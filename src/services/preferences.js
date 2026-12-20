import { publicNetworkUrl } from "../lib/safe-url.js";
import { DEFAULT_BLOSSOM_SERVERS } from "./blossom.js";
export const TEXT_SIZES = Object.freeze([0, 16, 20, 28, 32]);
export const DEFAULT_PREFERENCES = Object.freeze({
  // Note text size in px. 0 = automatic: the stylesheet picks 22 px on desktop screens and 20 px on phones.
  textSize: 0, badgeMode: "solid", badgeColor: "#1d9bf0", badgeColorB: "#a855f7",
  nsfw: "blur", mutedWords: [], mutedTags: [], groupNotifications: true,
  threadMentions: true, bookmarksVisibility: "local", zapAmount: 21,
  zapPresets: [21, 100, 500, 1000], articleLanguage: "all", customFeeds: [],
  mediaServers: [...DEFAULT_BLOSSOM_SERVERS], nip05Verification: true, followerIndex: true, developerMode: false,
});
let owner = "guest", revision = 0;
const color = (value, fallback) => /^#[a-f0-9]{6}$/i.test(value || "") ? value : fallback;
const terms = (value) => [...new Set((Array.isArray(value) ? value : String(value || "").split(/[,\n]/)).map((s) => String(s).trim().toLowerCase()).filter(Boolean))].slice(0, 100).map((s) => s.slice(0, 100));
export function sanitizePreferences(input = {}) {
  const d = DEFAULT_PREFERENCES;
  return {
    textSize: TEXT_SIZES.includes(Number(input.textSize)) ? Number(input.textSize) : d.textSize,
    badgeMode: input.badgeMode === "gradient" ? "gradient" : "solid",
    badgeColor: color(input.badgeColor, d.badgeColor), badgeColorB: color(input.badgeColorB, d.badgeColorB),
    nsfw: ["blur", "hide", "show"].includes(input.nsfw) ? input.nsfw : d.nsfw,
    mutedWords: terms(input.mutedWords), mutedTags: terms(input.mutedTags).map((s) => s.replace(/^#/, "")),
    groupNotifications: input.groupNotifications !== false, threadMentions: input.threadMentions !== false,
    bookmarksVisibility: ["local", "private", "public"].includes(input.bookmarksVisibility) ? input.bookmarksVisibility : "local",
    zapAmount: Number.isSafeInteger(Number(input.zapAmount)) && Number(input.zapAmount) > 0 && Number(input.zapAmount) <= 1000000 ? Number(input.zapAmount) : d.zapAmount,
    zapPresets: (Array.isArray(input.zapPresets) ? input.zapPresets : String(input.zapPresets || "21,100,500,1000").split(/[,\s]+/)).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0 && n <= 1000000).slice(0, 8),
    articleLanguage: /^(all|[a-z]{2})$/.test(input.articleLanguage || "") ? input.articleLanguage : "all",
    customFeeds: (Array.isArray(input.customFeeds) ? input.customFeeds : []).filter((v) => v && typeof v.name === "string" && typeof v.query === "string").slice(0, 20).map((v) => ({ name: v.name.slice(0, 60), query: v.query.slice(0, 500) })),
    // Every profile always has a Blossom server set: an empty list means "the defaults", never "none".
    mediaServers: ((list) => (list.length ? list : [...d.mediaServers]))([...new Set((Array.isArray(input.mediaServers) ? input.mediaServers : String(input.mediaServers || "").split(/[,\n]/)).map((url) => {
      const safe = publicNetworkUrl(String(url).trim());
      if (!safe) return null;
      const parsed = new URL(safe);
      if (parsed.search || parsed.hash) return null;
      parsed.pathname = parsed.pathname.replace(/\/?$/, "/");
      return parsed.href;
    }).filter(Boolean))].slice(0, 4)),
    nip05Verification: input.nip05Verification !== false, followerIndex: input.followerIndex !== false,
    developerMode: input.developerMode === true,
  };
}
let current = sanitizePreferences();
export const getPreferences = () => current;
export const preferencesRevision = () => revision;
function apply() {
  const root = globalThis.document?.documentElement;
  if (root) {
    if (current.textSize) {
      root.style.setProperty("--content-size", current.textSize + "px");
      root.style.setProperty("--content-scale", String(current.textSize / 16));
    } else {
      // Automatic: let the stylesheet decide (desktop vs phone).
      root.style.removeProperty("--content-size");
      root.style.removeProperty("--content-scale");
    }
    root.style.setProperty("--badge-a", current.badgeColor);
    root.style.setProperty("--badge-b", current.badgeMode === "gradient" ? current.badgeColorB : current.badgeColor);
    root.dataset.sensitive = current.nsfw;
  }
}
export function loadPreferences(identity = null) {
  owner = identity || "guest";
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem("outkast-preferences:" + owner) || "{}"); } catch {}
  current = sanitizePreferences(saved || {}); revision++; apply();
}
/** Another owner's saved preferences, without switching to them. */
export function peekPreferences(identity) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem("outkast-preferences:" + (identity || "guest")) || "{}"); } catch {}
  return sanitizePreferences(saved || {});
}
export function updatePreferences(patch) {
  current = sanitizePreferences({ ...current, ...patch }); revision++;
  try { localStorage.setItem("outkast-preferences:" + owner, JSON.stringify(current)); } catch {}
  apply();
  globalThis.dispatchEvent?.(new CustomEvent("outkast-preferences"));
}
export function hiddenByPreferences(event) {
  const text = event.content.toLowerCase();
  return current.mutedWords.some((word) => text.includes(word)) || event.tags.some((t) => t[0] === "t" && current.mutedTags.includes(t[1]?.toLowerCase()));
}
