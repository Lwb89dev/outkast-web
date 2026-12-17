// Tokenize links before checking extensions. Searching the whole note with a
// greedy URL prefix retries from every embedded "https://" on a failed match,
// which can block the browser on a single valid, long Nostr event.
const URL_TOKEN = /https?:\/\/[^\s<>"']+/gi;
const TRAILING_PUNCT = /[.,;:!?"'»”’\]})]+$/;

const EXT_TYPES = Object.freeze({
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jfif: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  apng: "image/apng",
  bmp: "image/bmp",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  ogv: "video/ogg",
  m3u8: "application/vnd.apple.mpegurl",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  m4a: "audio/mp4",
});

const SUPPORTED_IMAGE = /^image\/(png|jpeg|gif|webp|avif|apng|bmp)$/;
const SUPPORTED_VIDEO = /^video\/(mp4|webm|quicktime|x-m4v|ogg)$/;
const SUPPORTED_HLS = /^application\/(vnd\.apple\.mpegurl|x-mpegurl)$/;
const SUPPORTED_AUDIO = /^audio\/(mpeg|mp4|x-m4a|ogg|webm|wav|aac)$/;
const YT_ID = /^[A-Za-z0-9_-]{11}$/;

export function youtubeVideoId(url) {
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] || "";
    return YT_ID.test(id) ? id : null;
  }
  if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
    const v = url.searchParams.get("v");
    if (YT_ID.test(v || "")) return v;
    const parts = url.pathname.split("/").filter(Boolean);
    if (["shorts", "live", "embed", "v"].includes(parts[0]) && YT_ID.test(parts[1] || "")) return parts[1];
  }
  return null;
}

export function youtubeThumbnailId(url) {
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  if (!/(^|\.)(ytimg\.com|img\.youtube\.com)$/.test(host)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  if ((parts[0] === "vi" || parts[0] === "vi_webp") && YT_ID.test(parts[1] || "")) return parts[1];
  return null;
}

export function stripUrlTrailing(token) {
  let raw = String(token || "");
  let suffix = "";
  while (raw.length > 8) {
    const match = TRAILING_PUNCT.exec(raw);
    if (!match) break;
    const ch = raw[raw.length - 1];
    // Preserve balanced closing parentheses/brackets that belong to the URL (e.g. Wikipedia links).
    if (ch === ")" && (raw.split("(").length - 1) >= (raw.split(")").length - 1)) break;
    if (ch === "]" && (raw.split("[").length - 1) >= (raw.split("]").length - 1)) break;
    if (ch === "}" && (raw.split("{").length - 1) >= (raw.split("}").length - 1)) break;
    raw = raw.slice(0, -1);
    suffix = ch + suffix;
  }
  return { raw, suffix };
}

export function normalizeMediaType(type) {
  if (typeof type !== "string") return null;
  let clean = type.split(";")[0].trim().toLowerCase();
  if (clean === "image/jpg") clean = "image/jpeg";
  if (clean === "audio/mp3") clean = "audio/mpeg";
  if (SUPPORTED_IMAGE.test(clean) || SUPPORTED_VIDEO.test(clean) || SUPPORTED_HLS.test(clean) || SUPPORTED_AUDIO.test(clean)) return clean;
  return null;
}

function extensionType(pathname) {
  const segment = String(pathname || "").split("/").pop() || "";
  const cleaned = segment.replace(/:(?:orig|large|medium|small|thumb)$/i, "");
  const dot = cleaned.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = cleaned.slice(dot + 1).toLowerCase();
  return EXT_TYPES[ext] || null;
}

export function detectMediaType(url, meta = {}, depth = 0) {
  const fromMeta = normalizeMediaType(meta?.type);
  if (fromMeta) return fromMeta;
  if (!url) return null;
  const fromExt = extensionType(url.pathname);
  if (fromExt) return fromExt;
  for (const param of ["format", "fm"]) {
    const val = (url.searchParams.get(param) || "").toLowerCase();
    if (EXT_TYPES[val]) return EXT_TYPES[val];
  }
  if (depth === 0) {
    for (const param of ["u", "url"]) {
      const nested = url.searchParams.get(param);
      if (!nested || nested.length > 2048 || !/^https?:\/\//i.test(nested)) continue;
      try {
        const inner = new URL(nested);
        const innerType = detectMediaType(inner, {}, 1);
        if (innerType) return innerType;
      } catch {}
    }
  }
  if (meta?.hasImeta) return "image/png";
  if (/\/[a-f0-9]{64}$/i.test(url.pathname)) return "image/png";
  return null;
}

export function* mediaUrls(text, { imagesOnly = false } = {}) {
  for (const [token] of String(text || "").matchAll(URL_TOKEN)) {
    const { raw } = stripUrlTrailing(token);
    if (raw.length > 4096) continue;
    try {
      const parsed = new URL(raw);
      const type = detectMediaType(parsed);
      if (!type) continue;
      if (imagesOnly && !type.startsWith("image/")) continue;
      yield raw;
    } catch {}
  }
}
