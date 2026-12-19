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
});

// Audio files by extension. Pickers and drag-and-drop often report an empty or generic MIME type for less common
// formats (FLAC, Opus, AIFF, AMR…), so both the uploader and the feed fall back to the file name.
export const AUDIO_EXTENSIONS = Object.freeze({
  mp3: "audio/mpeg",
  mp2: "audio/mpeg",
  mpga: "audio/mpeg",
  m4a: "audio/mp4",
  m4b: "audio/mp4",
  m4r: "audio/mp4",
  aac: "audio/aac",
  adts: "audio/aac",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  spx: "audio/ogg",
  flac: "audio/flac",
  wav: "audio/wav",
  wave: "audio/wav",
  aif: "audio/aiff",
  aiff: "audio/aiff",
  aifc: "audio/aiff",
  weba: "audio/webm",
  mka: "audio/x-matroska",
  caf: "audio/x-caf",
  amr: "audio/amr",
  awb: "audio/amr-wb",
  "3ga": "audio/3gpp",
  wma: "audio/x-ms-wma",
  ape: "audio/x-ape",
  wv: "audio/x-wavpack",
  tta: "audio/x-tta",
  ac3: "audio/ac3",
  eac3: "audio/eac3",
  dts: "audio/vnd.dts",
  mid: "audio/midi",
  midi: "audio/midi",
  au: "audio/basic",
  snd: "audio/basic",
  ra: "audio/x-realaudio",
  dsf: "audio/x-dsf",
  dff: "audio/x-dff",
  mod: "audio/x-mod",
  xm: "audio/x-xm",
  it: "audio/x-it",
  s3m: "audio/x-s3m",
});
// Extensions too short or too generic to trust at the end of a web link ("page.it", "/docs/x.mod"): they still name
// an uploaded file, where the person picked it as audio, but a bare link with them stays a link.
const AMBIGUOUS_LINK_EXTENSIONS = new Set(["it", "mod", "xm", "s3m", "au", "snd", "ra", "dts", "mid", "midi", "dsf", "dff"]);
const ALL_EXT_TYPES = Object.freeze({
  ...EXT_TYPES,
  ...Object.fromEntries(Object.entries(AUDIO_EXTENSIONS).filter(([ext]) => !AMBIGUOUS_LINK_EXTENSIONS.has(ext))),
});
// Spellings browsers and servers use for the same audio format, folded into one so the player and the upload agree.
const AUDIO_ALIASES = Object.freeze({
  "audio/mp3": "audio/mpeg",
  "audio/x-mp3": "audio/mpeg",
  "audio/x-mpeg": "audio/mpeg",
  "audio/x-flac": "audio/flac",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/x-pn-wav": "audio/wav",
  "audio/x-m4a": "audio/mp4",
  "audio/m4a": "audio/mp4",
  "audio/x-aac": "audio/aac",
  "audio/aacp": "audio/aac",
  "audio/x-aiff": "audio/aiff",
  "audio/opus": "audio/ogg",
  "audio/vorbis": "audio/ogg",
  "audio/x-ogg": "audio/ogg",
  "application/ogg": "audio/ogg",
  "audio/x-midi": "audio/midi",
});

const SUPPORTED_IMAGE = /^image\/(png|jpeg|gif|webp|avif|apng|bmp)$/;
const SUPPORTED_VIDEO = /^video\/(mp4|webm|quicktime|x-m4v|ogg)$/;
const SUPPORTED_HLS = /^application\/(vnd\.apple\.mpegurl|x-mpegurl)$/;
// Any audio subtype is accepted: whether the browser can decode it is the player's concern, not the parser's.
const SUPPORTED_AUDIO = /^audio\/[a-z0-9][a-z0-9.+-]{0,63}$/;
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
  clean = AUDIO_ALIASES[clean] || clean;
  if (SUPPORTED_IMAGE.test(clean) || SUPPORTED_VIDEO.test(clean) || SUPPORTED_HLS.test(clean) || SUPPORTED_AUDIO.test(clean)) return clean;
  return null;
}

function extensionType(pathname) {
  const segment = String(pathname || "").split("/").pop() || "";
  const cleaned = segment.replace(/:(?:orig|large|medium|small|thumb)$/i, "");
  const dot = cleaned.lastIndexOf(".");
  if (dot < 0) return null;
  const ext = cleaned.slice(dot + 1).toLowerCase();
  return ALL_EXT_TYPES[ext] || null;
}

/** The audio MIME type a file name implies, or null. */
export function audioTypeFromName(name) {
  const match = /\.([a-z0-9]{1,5})$/i.exec(String(name || ""));
  return match ? AUDIO_EXTENSIONS[match[1].toLowerCase()] || null : null;
}

export function detectMediaType(url, meta = {}, depth = 0) {
  const fromMeta = normalizeMediaType(meta?.type);
  if (fromMeta) return fromMeta;
  if (!url) return null;
  const fromExt = extensionType(url.pathname);
  if (fromExt) return fromExt;
  for (const param of ["format", "fm"]) {
    const val = (url.searchParams.get(param) || "").toLowerCase();
    if (ALL_EXT_TYPES[val]) return ALL_EXT_TYPES[val];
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
