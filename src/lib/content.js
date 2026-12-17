import { privacyEnabled, avatarAllowed } from "../services/privacy.js";
import { publicNetworkUrl } from "./safe-url.js";
import { mediaUrls, stripUrlTrailing, normalizeMediaType, detectMediaType } from "./media-urls.js";
import { profileName, avatarUrl } from "../services/profiles.js";
import { sensitiveContent, isSensitive } from "./sensitive.js";
import { getPreferences } from "../services/preferences.js";
import { timeMarkup } from "../ui/time.js";
import { safeWebUrl } from "./safe-url.js";
import * as nip19 from "nostr-tools/nip19";
import { routeHash } from "./routes.js";
import { parseEmojiTags, builtinEmojiPath } from "../services/custom-emoji.js";
const CHEVRON_LEFT = '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m15 18-6-6 6-6"/></svg>';
const CHEVRON_RIGHT = '<svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m9 18 6-6-6-6"/></svg>';
export function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
export function renderCustomEmoji(emoji, alt = `:${emoji.shortcode}:`) {
  const local = builtinEmojiPath(emoji.url);
  return `<img class="custom-emoji" ${local ? `src="${escapeHtml(local)}"` : `data-avatar-src="${escapeHtml(emoji.url)}"`} alt="${escapeHtml(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
}
let contentProfiles = () => null, requestProfile = () => {}, contentEvent = () => null, requestEvent = () => {}, contentHidden = () => false;
export function configureContent(options) {
  contentProfiles = options.getProfile; requestProfile = options.requestProfile;
  contentEvent = options.getEvent || contentEvent; requestEvent = options.requestEvent || requestEvent;
  contentHidden = options.isHidden || contentHidden;
}
// References that resolve to a note this client has already received render as a quote card.
const QUOTABLE_KINDS = new Set([1, 20, 1068, 1111, 30023]);
const NOSTR_ENTITY_RE = /(?:nostr:)?(?:nevent|note|npub|nprofile|naddr)1[023456789acdefghjklmnpqrstuvwxyz]+/gi;
const NOSTR_QUOTE_RE = /(?:nostr:)?(?:nevent|note)1[023456789acdefghjklmnpqrstuvwxyz]+/gi;
export function quotedIds(event) {
  const ids = new Set((event?.tags || []).filter((t) => t[0] === "q" && /^[a-f0-9]{64}$/i.test(t[1] || "")).map((t) => t[1].toLowerCase()));
  for (const match of String(event?.content || "").matchAll(NOSTR_QUOTE_RE)) {
    try {
      const decoded = nip19.decode(match[0].replace(/^nostr:/i, "").toLowerCase());
      ids.add(decoded.type === "note" ? decoded.data : decoded.data.id);
    } catch {}
  }
  return [...ids].slice(0, 4);
}
const clampRatio = (w, h) => Math.min(21 / 9, Math.max(3 / 4, w / h));
function ratioOf(dim) {
  const match = /^(\d{2,5})x(\d{2,5})$/.exec(dim || "");
  return match ? clampRatio(Number(match[1]), Number(match[2])) : null;
}
export function renderMedia(url, type = "image/png", alt = "Immagine della nota", { dim = "" } = {}) {
  const safe = publicNetworkUrl(url);
  if (!safe) return "";
  const cleanType = normalizeMediaType(type);
  if (!cleanType) return "";
  if (cleanType.startsWith("image/")) {
    const ratio = ratioOf(dim);
    // Reserve the frame before the bytes arrive so the feed never jumps.
    return `<button type="button" class="media-frame" data-lightbox ${ratio ? `data-ar="${ratio.toFixed(4)}"` : ""} aria-label="${escapeHtml(alt)} · Ingrandisci"><img class="note-media" data-avatar-src="${escapeHtml(safe)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer"><span class="media-fallback">Immagine non disponibile</span></button>`;
  }
  // `#t=0.001` makes the browser show the first frame as the preview. Nothing is downloaded until the video is near
  // the screen: remote-avatars.js then switches preload from "none" to "metadata" (data-preview marks those videos).
  if (cleanType.startsWith("video/")) return `<video class="note-media" data-preview src="${escapeHtml(safe.includes("#") ? safe : safe + "#t=0.001")}" controls preload="none" playsinline referrerpolicy="no-referrer"></video>`;
  if (cleanType.startsWith("audio/")) return `<audio class="note-media" src="${escapeHtml(safe)}" controls preload="none"></audio>`;
  return "";
}
export const excerptOf = (text, max = 320) =>
  String(text)
    .replace(/https?:\/\/\S+/g, "")
    .replace(/(?:nostr:)?(?:nevent|note|naddr|nprofile|npub)1[023456789acdefghjklmnpqrstuvwxyz]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
// Pictures a quoted note carries (imeta first, then bare image links), shown compactly (or as a mini gallery).
function quoteThumb(quoted) {
  if (!privacyEnabled("media")) return "";
  const urls = [
    ...(quoted.tags || []).filter((t) => t[0] === "imeta").map((t) => {
      const m = (t.find((v) => v.startsWith("m ")) || "").slice(2);
      if (m && !normalizeMediaType(m)?.startsWith("image/")) return "";
      return (t.find((v) => v.startsWith("url ")) || "").slice(4);
    }),
    ...mediaUrls(quoted.content, { imagesOnly: true }),
  ];
  const seen = new Set(), items = [];
  for (const url of urls) {
    const safe = publicNetworkUrl(url);
    if (!safe || seen.has(safe)) continue;
    seen.add(safe);
    items.push(`<img data-avatar-src="${escapeHtml(safe)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`);
    if (items.length >= 4) break;
  }
  if (!items.length) return "";
  return items.length > 1
    ? `<span class="quote-thumb quote-thumb-gallery" data-n="${items.length}">${items.join("")}</span>`
    : `<span class="quote-thumb">${items[0]}</span>`;
}
// A quoted note reads as a quotation: its own framed card with the author, the time and the start of the text.
// Until the note arrives, a quiet placeholder keeps the frame so the layout does not jump when it does.
function quoteCard(id, { placeholder = false } = {}) {
  const quoted = contentEvent(id);
  const href = routeHash("thread", id);
  if (!quoted || !QUOTABLE_KINDS.has(quoted.kind)) {
    return placeholder
      ? `<a class="quote-card is-pending" href="${href}" aria-label="Nota citata"><span class="quote-head"><strong>Nota citata</strong></span><span class="quote-text">Apri la nota per leggerla.</span></a>`
      : "";
  }
  const name = escapeHtml(profileName(quoted.pubkey, contentProfiles(quoted.pubkey)));
  const picture = avatarAllowed(quoted.pubkey) && avatarUrl(contentProfiles(quoted.pubkey)?.picture);
  const avatarMark = `<span class="quote-avatar" aria-hidden="true"><span>${name.slice(0, 1).toUpperCase()}</span>${picture ? `<img data-avatar-image="${quoted.pubkey}" data-avatar-src="${escapeHtml(picture)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}</span>`;
  let body;
  if (contentHidden(quoted)) body = '<span class="quote-text is-note">Nota nascosta dalle tue impostazioni.</span>';
  else if (isSensitive(quoted) && getPreferences().nsfw !== "show")
    body = '<span class="quote-text is-note">Contenuto sensibile · aprila per vederlo.</span>';
  else {
    const title = quoted.kind === 30023 || quoted.kind === 20 ? (quoted.tags || []).find((t) => t[0] === "title")?.[1] || "" : "";
    const summary = quoted.kind === 30023 ? (quoted.tags || []).find((t) => t[0] === "summary")?.[1] || "" : "";
    const excerpt = excerptOf([title, summary || quoted.content].filter(Boolean).join(" — "));
    body = (excerpt ? `<span class="quote-text" data-user-content>${escapeHtml(excerpt)}</span>` : "") + quoteThumb(quoted);
  }
  return `<a class="quote-card" href="${href}" aria-label="Nota citata di ${name}"><span class="quote-head">${avatarMark}<strong data-user-content data-profile-name="${quoted.pubkey}">${name}</strong>${timeMarkup(quoted.created_at)}<span class="quote-tag">Nota citata</span></span>${body}</a>`;
}
export function renderText(text, { event = null } = {}) {
  const emojis = new Map(parseEmojiTags(event?.tags).map((e) => [":" + e.shortcode + ":", e]));
  const plain = (value) => value.split(/(:[A-Za-z0-9_-]{1,64}:)/g).map((part) =>
    emojis.has(part) && privacyEnabled("media") ? renderCustomEmoji(emojis.get(part)) : escapeHtml(part)).join("");
  const metadata = new Map();
  for (const tag of (event?.tags || []).filter((t) => t[0] === "imeta").slice(0, 32)) {
    const fields = Object.fromEntries(tag.slice(1).map((value) => { const i = value.indexOf(" "); return i > 0 ? [value.slice(0, i), value.slice(i + 1)] : [value, ""]; }));
    if (!fields.url) continue;
    const entry = { type: fields.m, dim: fields.dim, alt: fields.alt, hasImeta: !!(fields.m || fields.dim || fields.blurhash || fields.thumb) };
    metadata.set(fields.url, entry);
    const normalized = safeWebUrl(fields.url);
    if (normalized) metadata.set(normalized, entry);
  }
  const mediaSeen = new Set(), visuals = [], audios = [], cards = [], shownQuotes = new Set();
  const markup = text
    .split(
      /(https?:\/\/[^\s<>]+|(?:nostr:)?(?:nevent|note|npub|nprofile|naddr)1[023456789acdefghjklmnpqrstuvwxyz]+)/gi,
    )
    .map((part, i) => {
      if (i % 2 === 0) return plain(part);
      if (!/^https?:/i.test(part)) {
        try {
          const encoded = part.replace(/^nostr:/i, "").toLowerCase();
          const decoded = nip19.decode(encoded);
          if (decoded.type === "naddr") {
            if (![30023, 34550].includes(decoded.data.kind))
              return escapeHtml(part);
            return `<a class="nostr-reference" href="${routeHash(decoded.data.kind === 30023 ? "article" : "community", encoded)}">${decoded.data.kind === 30023 ? "Articolo" : "Community"} · ${escapeHtml(encoded.slice(0, 16))}…</a>`;
          }
          const isProfile =
            decoded.type === "npub" || decoded.type === "nprofile";
          const id =
            decoded.type === "npub" || decoded.type === "note"
              ? decoded.data
              : decoded.type === "nprofile"
                ? decoded.data.pubkey
                : decoded.data.id;
          if (isProfile) requestProfile(id);
          else if (cards.length < 4) {
            shownQuotes.add(id);
            const card = quoteCard(id, { placeholder: !!event });
            if (!contentEvent(id)) requestEvent(id);
            if (card) { if (!cards.includes(card)) cards.push(card); return ""; }
          }
          return `<a class="nostr-reference" href="${routeHash(isProfile ? "profile" : "thread", id)}" ${isProfile ? `data-profile-name="${id}" data-user-content` : ""}>${isProfile ? escapeHtml(profileName(id, contentProfiles(id))) : "Nota citata"}</a>`;
        } catch {
          return escapeHtml(part);
        }
      }
      const { raw, suffix } = stripUrlTrailing(part);
      const href = safeWebUrl(raw);
      if (!href) return escapeHtml(part);
      const url = new URL(href);
      const safe = escapeHtml(href);
      const meta = metadata.get(href) || metadata.get(raw) || {};
      const type = detectMediaType(url, meta);
      if (type && privacyEnabled("media")) {
        if (mediaSeen.has(href)) return escapeHtml(suffix);
        if (mediaSeen.size < 16) {
          const media = renderMedia(href, type, meta.alt || undefined, { dim: meta.dim });
          if (media) {
            mediaSeen.add(href);
            (type.startsWith("audio/") ? audios : visuals).push(media);
            return escapeHtml(suffix);
          }
        }
      }
      return `<a href="${safe}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${escapeHtml(raw)}</a>${escapeHtml(suffix)}`;
    })
    .join("");
  const gallery = visuals.length > 1
    ? `<span class="gallery-shell"><span class="note-gallery" data-n="${visuals.length}">${visuals.join("")}</span><button type="button" class="gallery-nav gallery-prev" data-gallery-dir="-1" aria-label="Immagine precedente" hidden>${CHEVRON_LEFT}</button><button type="button" class="gallery-nav gallery-next" data-gallery-dir="1" aria-label="Immagine successiva" hidden>${CHEVRON_RIGHT}</button></span>`
    : visuals.join("");
  const attachments = gallery + audios.join("");
  // A client that quotes only with a `q` tag (no reference in the text) still gets its quotation frame.
  if (event)
    for (const id of quotedIds(event)) {
      if (cards.length >= 4 || shownQuotes.has(id)) continue;
      shownQuotes.add(id);
      const card = quoteCard(id, { placeholder: true });
      if (!contentEvent(id)) requestEvent(id);
      if (!cards.includes(card)) cards.push(card);
    }
  const tail = attachments + cards.join("");
  return sensitiveContent((tail ? markup.trimEnd() : markup) + tail, event);
}

export function nostrHref(value) {
  try {
    if (!value.startsWith("nostr:")) return null;
    const encoded = value.slice(6),
      decoded = nip19.decode(encoded);
    if (decoded.type === "npub") return routeHash("profile", decoded.data);
    if (decoded.type === "nprofile")
      return routeHash("profile", decoded.data.pubkey);
    if (decoded.type === "note") return routeHash("thread", decoded.data);
    if (decoded.type === "nevent") return routeHash("thread", decoded.data.id);
    if (decoded.type === "naddr" && [30023, 34550].includes(decoded.data.kind))
      return routeHash(
        decoded.data.kind === 30023 ? "article" : "community",
        encoded,
      );
  } catch {}
  return null;
}
