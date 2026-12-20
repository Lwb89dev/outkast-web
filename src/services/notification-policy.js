import * as nip19 from "nostr-tools/nip19";
import { getPreferences } from "./preferences.js";

// The note a reply answers: the `reply`-marked e tag, else `root`, else the last unmarked one (NIP-10).
function answeredTag(event) {
  const refs = (event.tags || []).filter((t) => t[0] === "e" && /^[a-f0-9]{64}$/.test(t[1]) && t[3] !== "mention");
  return refs.find((t) => t[3] === "reply") || refs.find((t) => t[3] === "root") || refs.filter((t) => !t[3]).at(-1) || null;
}

function namesViewer(event, identity) {
  if (event.content.includes("nostr:" + nip19.npubEncode(identity))) return true;
  for (const match of event.content.matchAll(/nostr:(nprofile1[023456789acdefghjklmnpqrstuvwxyz]+)/g)) {
    try { if (nip19.decode(match[1]).data.pubkey === identity) return true; } catch {}
  }
  return false;
}

/**
 * Whether a received event is news for `identity`. A kind-1 reply is news when it answers one of the person's own
 * notes or names them in its text; a reply that only inherited their p tag somewhere down someone else's thread
 * counts only with the "thread mentions" preference. Without `isMine`, replies to one's own notes were dropped
 * whenever that preference was off, since they rarely name the author they answer.
 */
// `isSpam` judges text notifications (replies, mentions, comments); reactions, reposts and zaps carry no text to judge.
export function includeNotification(event, identity, preferences = getPreferences(), { isMine = () => false, isSpam = () => false } = {}) {
  if (!identity || event.pubkey === identity) return false;
  if ((event.kind === 1 || event.kind === 1111) && isSpam(event)) return false;
  if (event.kind !== 1) return true;
  const answered = answeredTag(event);
  if (!answered) return true;
  // NIP-10 lets the e tag carry the answered note's author: the cheapest proof the reply is to us.
  if (answered[4] === identity || isMine(answered[1])) return true;
  if (namesViewer(event, identity)) return true;
  return !!preferences.threadMentions;
}
