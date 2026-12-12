import { getEventHash, verifyEvent } from "nostr-tools/pure";
// Library memoization belongs to its original object. Never inherit a cached
// "verified" Symbol when an event is spread/copied and then modified.
const signatures = new Map();
export const MAX_EVENT_CHARS = 128 * 1024;
export function eventWithinLimits(event) {
  if (
    !event ||
    !Number.isSafeInteger(event.kind) ||
    event.kind < 0 ||
    !Number.isSafeInteger(event.created_at) ||
    event.created_at < 0 ||
    event.created_at > Math.floor(Date.now() / 1000) + 600 ||
    typeof event.content !== "string" ||
    event.content.length > MAX_EVENT_CHARS ||
    !Array.isArray(event.tags) ||
    event.tags.length > 2000
  )
    return false;
  let size = event.content.length;
  for (const tag of event.tags) {
    if (!Array.isArray(tag) || tag.length > 32) return false;
    for (const value of tag) {
      if (typeof value !== "string") return false;
      size += value.length;
      if (size > MAX_EVENT_CHARS) return false;
    }
  }
  return true;
}
export function verifyNostrEvent(event) {
  try {
    if (!eventWithinLimits(event)) return false;
    const clean = {
      id: event.id,
      pubkey: event.pubkey,
      created_at: event.created_at,
      kind: event.kind,
      tags: event.tags,
      content: event.content,
      sig: event.sig,
    };
    if (
      !/^[a-f0-9]{64}$/.test(clean.id) ||
      !/^[a-f0-9]{128}$/.test(clean.sig) ||
      getEventHash(clean) !== clean.id
    )
      return false;
    const key = clean.id + clean.sig;
    if (signatures.has(key)) return signatures.get(key);
    const valid = verifyEvent(clean);
    signatures.set(key, valid);
    if (signatures.size > 10000)
      signatures.delete(signatures.keys().next().value);
    return valid;
  } catch {
    return false;
  }
}
