import { publicNetworkUrl } from "./safe-url.js";
import { profileName } from "../services/profiles.js";
import { sensitiveContent } from "./sensitive.js";
import { safeWebUrl } from "./safe-url.js";
import * as nip19 from "nostr-tools/nip19";
import { routeHash } from "./routes.js";
export function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
let contentProfiles = () => null, requestProfile = () => {};
export function configureContent(options) { contentProfiles = options.getProfile; requestProfile = options.requestProfile; }
export function renderMedia(url, type = "image/png", alt = "Immagine della nota") {
  const safe = publicNetworkUrl(url);
  if (!safe) return "";
  if (/^image\/(png|jpeg|gif|webp|avif)$/.test(type))
    return `<img class="note-media" data-avatar-src="${escapeHtml(safe)}" alt="${escapeHtml(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
  if (/^video\/(mp4|webm)$/.test(type)) return `<video class="note-media" src="${escapeHtml(safe)}" controls preload="none" referrerpolicy="no-referrer"></video>`;
  if (/^audio\/(mpeg|ogg|webm|wav)$/.test(type)) return `<audio class="note-media" src="${escapeHtml(safe)}" controls preload="none"></audio>`;
  return "";
}
export function renderText(text, { event = null } = {}) {
  const metadata = new Map((event?.tags || []).filter((t) => t[0] === "imeta").slice(0, 8).map((tag) => {
    const fields = Object.fromEntries(tag.slice(1).map((value) => { const i = value.indexOf(" "); return [value.slice(0, i), value.slice(i + 1)]; }));
    return [fields.url, fields.m];
  }));
  const mediaSeen = new Set();
  const markup = text
    .split(
      /(https?:\/\/[^\s<>]+|(?:nostr:)?(?:nevent|note|npub|nprofile|naddr)1[023456789acdefghjklmnpqrstuvwxyz]+)/g,
    )
    .map((part, i) => {
      if (i % 2 === 0) return escapeHtml(part);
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
      const type = metadata.get(href) || metadata.get(part) || types[extension] || (/\/[a-f0-9]{64}$/i.test(url.pathname) ? "image/png" : null);
      if (type && mediaSeen.size < 8 && !mediaSeen.has(href)) {
        mediaSeen.add(href);
        const media = renderMedia(href, type);
        if (media) return media;
      }
      return `<a href="${safe}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${escapeHtml(part)}</a>`;
    })
    .join("");
  return sensitiveContent(markup, event);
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
