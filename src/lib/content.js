import { privacyEnabled, avatarAllowed } from "../services/privacy.js";
import { publicNetworkUrl } from "./safe-url.js";
import { mediaUrls, stripUrlTrailing, normalizeMediaType, detectMediaType, youtubeVideoId, youtubeThumbnailId } from "./media-urls.js";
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
const PLAY_ICON = '<svg class="icon" width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M8 5.14v14l11-7-11-7z"/></svg>';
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
const NON_QUOTABLE_KINDS = new Set([0, 3, 5, 7, 9735]);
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
export function renderVideoCard(href, { thumb = "", label = "Video", alt = "Anteprima video" } = {}) {
  const safeHref = safeWebUrl(href);
  if (!safeHref) return "";
  const safeThumb = publicNetworkUrl(thumb);
  return `<a class="video-card" href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" aria-label="${escapeHtml(`${label} · Apri video`)}">${safeThumb ? `<img class="note-media" data-avatar-src="${escapeHtml(safeThumb)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}<span class="video-card-play" aria-hidden="true">${PLAY_ICON}</span><span class="video-card-badge">${escapeHtml(label)}</span></a>`;
}
const AUDIO_PLAY_ICON = '<svg class="icon audio-icon-play" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M8 5.14v13.72a1 1 0 0 0 1.52.85l11-6.86a1 1 0 0 0 0-1.7l-11-6.86A1 1 0 0 0 8 5.14Z"/></svg>';
const AUDIO_PAUSE_ICON = '<svg class="icon audio-icon-pause" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><rect x="6" y="4.5" width="4" height="15" rx="1.2"/><rect x="14" y="4.5" width="4" height="15" rx="1.2"/></svg>';
const AUDIO_DOWNLOAD_ICON = '<svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 15V3"/><path d="m7 10 5 5 5-5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/></svg>';
const AUDIO_LABELS = { mpeg: "MP3", mp4: "M4A", aac: "AAC", ogg: "OGG", flac: "FLAC", wav: "WAV", aiff: "AIFF", webm: "WEBM", "x-matroska": "MKA", "x-caf": "CAF", amr: "AMR", "amr-wb": "AMR-WB", "3gpp": "3GP", "x-ms-wma": "WMA", "x-ape": "APE", "x-wavpack": "WV", midi: "MIDI" };
function audioLabel(type, size) {
  const sub = type.slice(6);
  const name = AUDIO_LABELS[sub] || sub.replace(/^(x-|vnd\.)/, "").toUpperCase().slice(0, 8);
  const bytes = Number(size);
  const weight = Number.isSafeInteger(bytes) && bytes > 0
    ? bytes >= 1048576 ? (bytes / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.max(1, Math.round(bytes / 1024)) + " kB"
    : "";
  return [name, weight].filter(Boolean).join(" · ");
}
// The audio player starts as plain markup: nothing is fetched and no library is loaded until the person presses play
// (src/ui/audio-player.js then mounts the waveform). The download link keeps every format usable, even one this
// browser cannot decode.
function renderAudio(safe, type, size, alt) {
  const label = audioLabel(type, size);
  const title = alt && alt !== "Immagine della nota" ? alt : "Audio";
  return `<div class="audio-player" data-audio-player data-src="${escapeHtml(safe)}" data-type="${escapeHtml(type)}"${Number.isSafeInteger(Number(size)) && Number(size) > 0 ? ` data-size="${Number(size)}"` : ""} role="group" aria-label="${escapeHtml(title)}"><button type="button" class="audio-toggle" data-audio-toggle aria-label="Riproduci l’audio" title="Riproduci">${AUDIO_PLAY_ICON}${AUDIO_PAUSE_ICON}</button><div class="audio-body"><div class="audio-wave" data-audio-wave aria-label="Posizione nell’audio"><span class="audio-wave-idle" aria-hidden="true"></span></div><div class="audio-meta"><span class="audio-time" data-audio-time>0:00</span><span class="audio-format">${escapeHtml(label)}</span><span class="audio-status" data-audio-status role="status"></span><button type="button" class="audio-rate" data-audio-rate aria-label="Velocità di riproduzione: 1×" title="Velocità">1×</button><a class="audio-download" href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" download aria-label="Scarica l’audio" title="Scarica">${AUDIO_DOWNLOAD_ICON}</a></div></div></div>`;
}
export function renderMedia(url, type = "image/png", alt = "Immagine della nota", { dim = "", poster = "", size = "" } = {}) {
  const safe = publicNetworkUrl(url);
  if (!safe) return "";
  const cleanType = normalizeMediaType(type);
  if (!cleanType) return "";
  if (cleanType.startsWith("image/")) {
    const ratio = ratioOf(dim);
    // Reserve the frame before the bytes arrive so the feed never jumps.
    return `<button type="button" class="media-frame" data-lightbox ${ratio ? `data-ar="${ratio.toFixed(4)}"` : ""} aria-label="${escapeHtml(alt)} · Ingrandisci"><img class="note-media" data-avatar-src="${escapeHtml(safe)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer"><span class="media-fallback">Immagine non disponibile</span></button>`;
  }
  if (cleanType.startsWith("application/")) {
    const host = new URL(safe).hostname.replace(/^www\./, "");
    return renderVideoCard(safe, { thumb: poster, label: host, alt: alt || "Anteprima video" });
  }
  // `#t=0.001` makes the browser show the first frame as the preview. Nothing is downloaded until the video is near
  // the screen: remote-avatars.js then switches preload from "none" to "metadata" (data-preview marks those videos).
  const safePoster = publicNetworkUrl(poster);
  if (cleanType.startsWith("video/")) return `<video class="note-media" data-preview src="${escapeHtml(safe.includes("#") ? safe : safe + "#t=0.001")}"${safePoster ? ` poster="${escapeHtml(safePoster)}"` : ""} controls preload="none" playsinline referrerpolicy="no-referrer"></video>`;
  if (cleanType.startsWith("audio/")) return renderAudio(safe, cleanType, size, alt);
  return "";
}
export const excerptOf = (text, max = 320) =>
  String(text)
    .replace(/https?:\/\/\S+/g, "")
    .replace(/(?:nostr:)?(?:nevent|note|naddr|nprofile|npub)1[023456789acdefghjklmnpqrstuvwxyz]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
// Pictures a quoted note carries (imeta/cover first, then bare image links), shown compactly (or as a mini gallery).
function quoteThumb(quoted) {
  if (!privacyEnabled("media")) return "";
  const imetaUrls = [];
  for (const t of (quoted.tags || []).filter((t) => t[0] === "imeta")) {
    const m = (t.find((v) => v.startsWith("m ")) || "").slice(2);
    const thumb = (t.find((v) => v.startsWith("image ")) || t.find((v) => v.startsWith("thumb ")) || "").replace(/^(?:image|thumb) /, "");
    if (thumb) imetaUrls.push(thumb);
    if (!m || normalizeMediaType(m)?.startsWith("image/")) {
      const u = (t.find((v) => v.startsWith("url ")) || "").slice(4);
      if (u) imetaUrls.push(u);
    }
  }
  const cover = (quoted.tags || []).find((t) => t[0] === "image" && t[1])?.[1] || "";
  const ytThumbs = [];
  for (const [token] of String(quoted.content || "").matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    try {
      const id = youtubeVideoId(new URL(stripUrlTrailing(token).raw));
      if (id) ytThumbs.push(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
    } catch {}
  }
  const urls = [
    ...imetaUrls,
    ...(cover ? [cover] : []),
    ...ytThumbs,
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
  let quoted = contentEvent(id);
  const href = routeHash("thread", id);
  if (quoted && (quoted.kind === 6 || quoted.kind === 16) && quoted.content) {
    try {
      const inner = JSON.parse(quoted.content);
      if (inner && typeof inner.pubkey === "string" && typeof inner.content === "string") quoted = inner;
    } catch {}
  }
  if (!quoted || NON_QUOTABLE_KINDS.has(quoted.kind)) {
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
    const title = (quoted.tags || []).find((t) => t[0] === "title")?.[1] || "";
    const summary = quoted.kind === 30023 || quoted.kind === 30024 || quoted.kind === 30311
      ? (quoted.tags || []).find((t) => t[0] === "summary")?.[1] || ""
      : "";
    const excerpt = excerptOf([title, summary || quoted.content].filter(Boolean).join(" — "));
    const thumb = quoteThumb(quoted);
    body = (excerpt ? `<span class="quote-text" data-user-content>${escapeHtml(excerpt)}</span>` : "") + thumb
      || '<span class="quote-text is-note">Contenuto multimediale</span>';
  }
  return `<a class="quote-card" href="${href}" aria-label="Nota citata di ${name}"><span class="quote-head">${avatarMark}<strong data-user-content data-profile-name="${quoted.pubkey}">${name}</strong>${timeMarkup(quoted.created_at)}<span class="quote-tag">Nota citata</span></span>${body}</a>`;
}
export function renderText(text, { event = null } = {}) {
  const emojis = new Map(parseEmojiTags(event?.tags).map((e) => [":" + e.shortcode + ":", e]));
  const plain = (value) => value.split(/(:[A-Za-z0-9_-]{1,64}:)/g).map((part) =>
    emojis.has(part) && privacyEnabled("media") ? renderCustomEmoji(emojis.get(part)) : escapeHtml(part)).join("");
  const metadata = new Map(), imetaEntries = [], pairedThumbs = new Set();
  for (const tag of (event?.tags || []).filter((t) => t[0] === "imeta").slice(0, 32)) {
    const fields = Object.fromEntries(tag.slice(1).map((value) => { const i = value.indexOf(" "); return i > 0 ? [value.slice(0, i), value.slice(i + 1)] : [value, ""]; }));
    if (!fields.url) continue;
    const poster = fields.image || fields.thumb || "";
    const entry = { url: fields.url, type: fields.m, dim: fields.dim, alt: fields.alt, size: fields.size, poster, hasImeta: !!(fields.m || fields.dim || fields.blurhash || fields.thumb || fields.image) };
    metadata.set(fields.url, entry);
    const normalized = safeWebUrl(fields.url);
    if (normalized) metadata.set(normalized, entry);
    imetaEntries.push(entry);
    if (poster) {
      pairedThumbs.add(poster);
      const normPoster = safeWebUrl(poster);
      if (normPoster) pairedThumbs.add(normPoster);
    }
  }
  const youtubeIds = new Set();
  for (const [token] of String(text || "").matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    try {
      const ytId = youtubeVideoId(new URL(stripUrlTrailing(token).raw));
      if (ytId) youtubeIds.add(ytId);
    } catch {}
  }
  const qHints = new Map();
  for (const t of (event?.tags || [])) {
    if (t[0] === "q" && /^[a-f0-9]{64}$/i.test(t[1] || "")) {
      const qid = t[1].toLowerCase();
      qHints.set(qid, { relays: t[2] ? [t[2]] : [], author: /^[a-f0-9]{64}$/i.test(t[3] || "") ? t[3].toLowerCase() : "" });
    }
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
            if (!contentEvent(id)) {
              const qh = qHints.get(id);
              const relays = [...(decoded.type === "nevent" && Array.isArray(decoded.data.relays) ? decoded.data.relays : []), ...(qh?.relays || [])];
              const author = (decoded.type === "nevent" && decoded.data.author) || qh?.author || "";
              requestEvent(id, relays.length || author ? { relays, author } : undefined);
            }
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
      const ytId = youtubeVideoId(url);
      if (ytId && privacyEnabled("media")) {
        const ytKey = "yt:" + ytId;
        if (mediaSeen.has(ytKey)) return escapeHtml(suffix);
        if (mediaSeen.size < 16) {
          const card = renderVideoCard(href, { thumb: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`, label: "YouTube" });
          if (card) { mediaSeen.add(ytKey); visuals.push(card); return escapeHtml(suffix); }
        }
      }
      const ytThumbId = youtubeThumbnailId(url);
      if (ytThumbId && youtubeIds.has(ytThumbId) && privacyEnabled("media")) return escapeHtml(suffix);
      if ((pairedThumbs.has(href) || pairedThumbs.has(raw)) && privacyEnabled("media")) return escapeHtml(suffix);
      const meta = metadata.get(href) || metadata.get(raw) || {};
      const type = detectMediaType(url, meta);
      if (type && privacyEnabled("media")) {
        if (mediaSeen.has(href)) return escapeHtml(suffix);
        if (mediaSeen.size < 16) {
          const media = renderMedia(href, type, meta.alt || undefined, { dim: meta.dim, poster: meta.poster, size: meta.size });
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
  if (privacyEnabled("media")) {
    for (const meta of imetaEntries) {
      const href = safeWebUrl(meta.url);
      if (!href || mediaSeen.has(href) || mediaSeen.size >= 16) continue;
      let type = null;
      try { type = detectMediaType(new URL(href), meta); } catch {}
      if (!type) continue;
      const media = renderMedia(href, type, meta.alt || undefined, { dim: meta.dim, poster: meta.poster, size: meta.size });
      if (media) {
        mediaSeen.add(href);
        (type.startsWith("audio/") ? audios : visuals).push(media);
      }
    }
  }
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
      if (!contentEvent(id)) {
        const qh = qHints.get(id);
        requestEvent(id, qh && (qh.relays.length || qh.author) ? qh : undefined);
      }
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
