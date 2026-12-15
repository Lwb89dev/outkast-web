// Tokenize links before checking extensions. Searching the whole note with a
// greedy URL prefix retries from every embedded "https://" on a failed match,
// which can block the browser on a single valid, long Nostr event.
const URL_TOKEN = /https?:\/\/[^\s<>"']+/gi;
const IMAGE_URL = /^https?:\/\/[^\s<>"']+\.(?:png|jpe?g|gif|webp|avif)(?:\?[^\s<>"']*)?/i;
const MEDIA_URL = /^https?:\/\/[^\s<>"']+\.(?:png|jpe?g|gif|webp|avif|mp4|webm|m4v|mov|mp3|ogg|wav)(?:[?#][^\s<>"']*)?/i;

export function* mediaUrls(text, { imagesOnly = false } = {}) {
  const pattern = imagesOnly ? IMAGE_URL : MEDIA_URL;
  for (const [token] of String(text || "").matchAll(URL_TOKEN)) {
    const match = pattern.exec(token);
    if (match) yield match[0];
  }
}
