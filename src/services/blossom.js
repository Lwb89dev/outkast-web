import { remoteJson } from "../lib/remote-json.js";
import { publicNetworkUrl } from "../lib/safe-url.js";
import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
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
  if (!file || file.size === 0 || file.size > MAX_UPLOAD_BYTES)
    throw new Error("Scegli un file non vuoto di massimo 25 MB.");
  if (
    !/^(image\/(jpeg|png|gif|webp|avif)|video\/(mp4|webm)|audio\/(mpeg|ogg|webm|wav))$/.test(
      file.type,
    )
  )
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
      "Content-Type": file.type,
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
  return { ...descriptor, url: url.href, type: file.type };
}
