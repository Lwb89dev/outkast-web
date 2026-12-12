import * as nip19 from "nostr-tools/nip19";
import { parentId } from "./thread.js";
import { getPreferences } from "./preferences.js";
export function includeNotification(event, identity, preferences = getPreferences()) {
  if (!identity || event.pubkey === identity) return false;
  if (preferences.threadMentions || event.kind !== 1 || !parentId(event)) return true;
  if (event.content.includes("nostr:" + nip19.npubEncode(identity))) return true;
  for (const match of event.content.matchAll(/nostr:(nprofile1[023456789acdefghjklmnpqrstuvwxyz]+)/g)) {
    try { if (nip19.decode(match[1]).data.pubkey === identity) return true; } catch {}
  }
  return false;
}
