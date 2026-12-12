// Plain-text previews for places that must never show raw Nostr identifiers (notifications, palette):
// people become "@name", notes become a short marker, links shrink to their host.
import * as nip19 from "nostr-tools/nip19";

const PEOPLE = /(?:nostr:)?(?:npub1|nprofile1)[023456789acdefghjklmnpqrstuvwxyz]+/g;
const NOTES = /(?:nostr:)?(?:nevent1|note1|naddr1)[023456789acdefghjklmnpqrstuvwxyz]+/g;

export function plainPreview(text, nameOf, limit = 280) {
  return String(text || "")
    .replace(PEOPLE, (match) => {
      try {
        const decoded = nip19.decode(match.replace(/^nostr:/, ""));
        return "@" + nameOf(decoded.type === "npub" ? decoded.data : decoded.data.pubkey);
      } catch {
        return "@utente";
      }
    })
    .replace(NOTES, "↳ nota citata")
    .replace(/https?:\/\/\S+/g, (url) => {
      try {
        return new URL(url).hostname;
      } catch {
        return "link";
      }
    })
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}
