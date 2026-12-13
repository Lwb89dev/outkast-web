import { privacyEnabled, avatarAllowed } from "../services/privacy.js";
import { publicNetworkUrl } from "./safe-url.js";
import { profileName, avatarUrl } from "../services/profiles.js";
import { sensitiveContent, isSensitive } from "./sensitive.js";
import { getPreferences } from "../services/preferences.js";
import { timeMarkup } from "../ui/time.js";
import { safeWebUrl } from "./safe-url.js";
import * as nip19 from "nostr-tools/nip19";
import { routeHash } from "./routes.js";
import { parseEmojiTags, builtinEmojiPath } from "../services/custom-emoji.js";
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
export function quotedIds(event) {
  const ids = new Set((event?.tags || []).filter((t) => t[0] === "q" && /^[a-f0-9]{64}$/.test(t[1] || "")).map((t) => t[1]));
  for (const match of String(event?.content || "").matchAll(/(?:nostr:)?(nevent1|note1)[023456789acdefghjklmnpqrstuvwxyz]+/g)) {
    try {
      const decoded = nip19.decode(match[0].replace(/^nostr:/, ""));
      ids.add(decoded.type === "note" ? decoded.data : decoded.data.id);
    } catch {}
  }
  return [...ids].slice(0, 2);
}
const clampRatio = (w, h) => Math.min(21 / 9, Math.max(3 / 4, w / h));
function ratioOf(dim) {
  const match = /^(\d{2,5})x(\d{2,5})$/.exec(dim || "");
  return match ? clampRatio(Number(match[1]), Number(match[2])) : null;
}
export function renderMedia(url, type = "image/png", alt = "Immagine della nota", { dim = "" } = {}) {
  const safe = publicNetworkUrl(url);
  if (!safe) return "";
  if (/^image\/(png|jpeg|gif|webp|avif)$/.test(type)) {
    const ratio = ratioOf(dim);
    // Reserve the frame before the bytes arrive so the feed never jumps.
    return `<button type="button" class="media-frame" data-lightbox ${ratio ? `data-ar="${ratio.toFixed(4)}"` : ""} aria-label="${escapeHtml(alt)} · Ingrandisci"><img class="note-media" data-avatar-src="${escapeHtml(safe)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer"><span class="media-fallback">Immagine non disponibile</span></button>`;
  }
  // `#t=0.001` makes the browser show the first frame as the preview. Nothing is downloaded until the video is near
  // the screen: remote-avatars.js then switches preload from "none" to "metadata" (data-preview marks those videos).
  if (/^video\/(mp4|webm)$/.test(type)) return `<video class="note-media" data-preview src="${escapeHtml(safe.includes("#") ? safe : safe + "#t=0.001")}" controls preload="none" playsinline referrerpolicy="no-referrer"></video>`;
  if (/^audio\/(mpeg|ogg|webm|wav)$/.test(type)) return `<audio class="note-media" src="${escapeHtml(safe)}" controls preload="none"></audio>`;
  return "";
}
export const excerptOf = (text, max = 320) =>
  String(text)
    .replace(/https?:\/\/\S+/g, "")
    .replace(/(?:nostr:)?(?:nevent|note|naddr|nprofile|npub)1[023456789acdefghjklmnpqrstuvwxyz]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
// The first picture a quoted note carries (imeta first, then a bare image link), shown small.
function quoteThumb(quoted) {
  if (!privacyEnabled("media")) return "";
  const urls = [
    ...(quoted.tags || []).filter((t) => t[0] === "imeta").map((t) => (t.find((v) => v.startsWith("url ")) || "").slice(4)),
    ...(String(quoted.content).match(/https?:\/\/[^\s<>]+\.(?:png|jpe?g|gif|webp|avif)(?:\?[^\s<>]*)?/gi) || []),
  ];
  for (const url of urls) {
    const safe = publicNetworkUrl(url);
    if (safe) return `<span class="quote-thumb"><img data-avatar-src="${escapeHtml(safe)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"></span>`;
  }
  return "";
}
// A quoted note reads as a quotation: its own framed card with the author, the time and the start of the text.
// Until the note arrives, a quiet placeholder keeps the frame so the layout does not jump when it does.
function quoteCard(id, { placeholder = false } = {}) {
  const quoted = contentEvent(id);
  const href = routeHash("thread", id);
  if (!quoted || quoted.kind !== 1) {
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
    const excerpt = excerptOf(quoted.content);
    body = (excerpt ? `<span class="quote-text" data-user-content>${escapeHtml(excerpt)}</span>` : "") + quoteThumb(quoted);
  }
  return `<a class="quote-card" href="${href}" aria-label="Nota citata di ${name}"><span class="quote-head">${avatarMark}<strong data-user-content data-profile-name="${quoted.pubkey}">${name}</strong>${timeMarkup(quoted.created_at)}<span class="quote-tag">Nota citata</span></span>${body}</a>`;
}
export function renderText(text, { event = null } = {}) {
  const emojis = new Map(parseEmojiTags(event?.tags).map((e) => [":" + e.shortcode + ":", e]));
  const plain = (value) => value.split(/(:[A-Za-z0-9_-]{1,64}:)/g).map((part) =>
    emojis.has(part) && privacyEnabled("media") ? renderCustomEmoji(emojis.get(part)) : escapeHtml(part)).join("");
  const metadata = new Map((event?.tags || []).filter((t) => t[0] === "imeta").slice(0, 8).map((tag) => {
    const fields = Object.fromEntries(tag.slice(1).map((value) => { const i = value.indexOf(" "); return [value.slice(0, i), value.slice(i + 1)]; }));
    return [fields.url, { type: fields.m, dim: fields.dim }];
  }));
  const mediaSeen = new Set(), pictures = [], players = [], cards = [], shownQuotes = new Set();
  const markup = text
    .split(
      /(https?:\/\/[^\s<>]+|(?:nostr:)?(?:nevent|note|npub|nprofile|naddr)1[023456789acdefghjklmnpqrstuvwxyz]+)/g,
    )
    .map((part, i) => {
      if (i % 2 === 0) return plain(part);
      if (!/^https?:/.test(part)) {
        try {
          const decoded = nip19.decode(part.replace(/^nostr:/, ""));
          if (decoded.type === "naddr") {
            if (![30023, 34550].includes(decoded.data.kind))
              return escapeHtml(part);
            return `<a class="nostr-reference" href="${routeHash(decoded.data.kind === 30023 ? "article" : "community", part.slice(6))}">${decoded.data.kind === 30023 ? "Articolo" : "Community"} · ${escapeHtml(part.slice(6, 22))}…</a>`;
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
          else if (cards.length < 2) {
            shownQuotes.add(id);
            const card = quoteCard(id);
            if (card) { if (!cards.includes(card)) cards.push(card); return ""; }
            requestEvent(id);
          }
          return `<a class="nostr-reference" href="${routeHash(isProfile ? "profile" : "thread", id)}" ${isProfile ? `data-profile-name="${id}" data-user-content` : ""}>${isProfile ? escapeHtml(profileName(id, contentProfiles(id))) : "Nota citata"}</a>`;
        } catch {
          return escapeHtml(part);
        }
      }
      const href = safeWebUrl(part);
      if (!href) return escapeHtml(part);
      const url = new URL(href);
      const safe = escapeHtml(href);
      const extension = url.pathname.split(".").pop().toLowerCase();
      const types = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", mp4: "video/mp4", webm: "video/webm", mp3: "audio/mpeg", ogg: "audio/ogg" };
      const meta = metadata.get(href) || metadata.get(part) || {};
      const type = meta.type || types[extension] || (/\/[a-f0-9]{64}$/i.test(url.pathname) ? "image/png" : null);
      if (type && mediaSeen.size < 8 && !mediaSeen.has(href) && privacyEnabled("media")) {
        mediaSeen.add(href);
        const media = renderMedia(href, type, undefined, { dim: meta.dim });
        if (media) { (type.startsWith("image/") ? pictures : players).push(media); return ""; }
      }
      return `<a href="${safe}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${escapeHtml(part)}</a>`;
    })
    .join("");
  const attachments = (pictures.length > 1 ? `<span class="note-gallery" data-n="${pictures.length}">${pictures.join("")}</span>` : pictures.join("")) + players.join("");
  // A client that quotes only with a `q` tag (no reference in the text) still gets its quotation frame.
  if (event)
    for (const id of quotedIds(event)) {
      if (cards.length >= 2 || shownQuotes.has(id)) continue;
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
