import { remoteJson } from "../lib/remote-json.js";
import { publicNetworkUrl } from "../lib/safe-url.js";
import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
import { audioTypeFromName, normalizeMediaType } from "../lib/media-urls.js";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
// Audio may be larger than pictures and videos, but must stay strictly below 50 MB.
export const MAX_AUDIO_UPLOAD_BYTES = 50 * 1024 * 1024;
const VISUAL_UPLOAD = /^(image\/(jpeg|png|gif|webp|avif)|video\/(mp4|webm))$/;

/**
 * The MIME type a picked file is uploaded with, or "" when it is not accepted. Pictures and videos keep the short
 * allow-list; audio is accepted in any format, from the reported type or, when the browser reports none or a generic
 * one (FLAC, Opus, AIFF and friends often arrive as "" or application/octet-stream), from the file extension.
 */
export function uploadTypeOf(file) {
  const reported = String(file?.type || "").split(";")[0].trim().toLowerCase();
  if (VISUAL_UPLOAD.test(reported)) return reported;
  const normalized = normalizeMediaType(reported);
  if (normalized?.startsWith("audio/")) return normalized;
  if (!reported || reported === "application/octet-stream" || reported === "application/ogg" || reported === "video/ogg")
    return audioTypeFromName(file?.name) || (reported === "application/ogg" ? "audio/ogg" : "");
  return "";
}
// The servers every profile starts with, as in the OUTKAST Android app: public Blossom servers that take an
// anonymous-friendly upload. The first two are what a new profile gets in its settings; all of them stay behind the
// person's own list as fallbacks, so one server going away never leaves a profile unable to upload.
export const DEFAULT_BLOSSOM_SERVERS = Object.freeze([
  "https://blossom.band/",
  "https://cdn.nostrcheck.me/",
]);
export const FALLBACK_BLOSSOM_SERVERS = Object.freeze([
  "https://cdn.hzrd149.com/",
  "https://cdn.satellite.earth/",
]);
/** The person's servers first, then the built-in ones, without repeats. */
export function blossomServerList(preferred = []) {
  const list = [];
  for (const value of [...preferred, ...DEFAULT_BLOSSOM_SERVERS, ...FALLBACK_BLOSSOM_SERVERS]) {
    try {
      const href = blossomServer(value).href;
      if (!list.includes(href)) list.push(href);
    } catch {}
  }
  return list;
}
const STOP = /Sessione cambiata|annullat|Scegli un file|Formato non supportato|AbortError/i;
export function blossomServer(value) {
  const url = new URL(value);
  if (
    !publicNetworkUrl(url.href) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Inserisci un server Blossom HTTPS valido.");
  url.pathname = url.pathname.replace(/\/?$/, "/");
  return url;
}
export async function uploadMedia({
  file,
  server,
  identity,
  signEvent,
  isCurrent,
  fetchImpl = fetch,
  signal,
}) {
  const base = blossomServer(server);
  const type = uploadTypeOf(file);
  const audio = type.startsWith("audio/");
  if (!file || file.size === 0) throw new Error("Scegli un file non vuoto.");
  if (audio && file.size >= MAX_AUDIO_UPLOAD_BYTES)
    throw new Error("Scegli un file audio più piccolo di 50 MB.");
  if (!audio && file.size > MAX_UPLOAD_BYTES)
    throw new Error("Scegli un file non vuoto di massimo 25 MB (gli audio fino a 50 MB).");
  if (!type)
    throw new Error(
      "Formato non supportato: scegli un’immagine, un video o un audio.",
    );
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await file.arrayBuffer(),
  );
  const hash = Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  const now = Math.floor(Date.now() / 1000);
  const auth = await signEvent({
    kind: 24242,
    pubkey: identity,
    created_at: now,
    tags: [
      ["t", "upload"],
      ["x", hash],
      ["server", base.hostname],
      ["expiration", String(now + 300)],
    ],
    content: "Upload pubblico di un file su " + base.hostname,
  });
  if (!isCurrent() || auth.pubkey !== identity || !verifyEvent(auth))
    throw new Error("Sessione cambiata: upload annullato.");
  const token = btoa(JSON.stringify(auth))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const descriptor = await remoteJson(new URL("upload", base), {
    fetchImpl,
    timeout: 120000,
    method: "PUT",
    body: file,
    headers: {
      Authorization: "Nostr " + token,
      "Content-Type": type,
      "X-SHA-256": hash,
    },
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    signal,
  });
  const url = new URL(descriptor.url);
  if (
    !publicNetworkUrl(url.href) ||
    url.username ||
    url.password ||
    descriptor.sha256 !== hash ||
    descriptor.size !== file.size
  )
    throw new Error("Il server ha restituito metadati del file non validi.");
  if (!isCurrent())
    throw new Error(
      "Sessione cambiata. Il file è stato caricato ma non aggiunto alla bozza.",
    );
  return { ...descriptor, url: url.href, type };
}

// Tries each server in turn until one accepts. A reason that no other server could change (the person changed
// identity, cancelled, or the file itself is refused) stops the loop at once instead of repeating a signature prompt.
export async function uploadMediaAnywhere({ servers, ...options }) {
  const failures = [];
  for (const server of servers) {
    try {
      return { ...(await uploadMedia({ ...options, server })), server };
    } catch (error) {
      if (error?.name === "AbortError" || STOP.test(error?.message || "")) throw error;
      failures.push(`${new URL(server).hostname}: ${error?.message || "errore"}`);
    }
  }
  throw new Error(`Nessun server Blossom ha accettato il file. ${failures.slice(0, 2).join(" · ")}`);
}
