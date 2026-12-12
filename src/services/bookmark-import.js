import { verifyNostrEvent } from "../lib/event-verification.js";
import { unlockList } from "./private-lists.js";

// Other Nostr apps keep a person's saved notes in three NIP-51 shapes, and OUTKAST reads all of them:
//   10003  the standard bookmark list (Damus, Amethyst, Primal, Coracle, Jumble…)
//   30003  named bookmark sets, one event per set (Amethyst, noStrudel, Yakihonne…)
//   30001  the old generic list that used d="bookmark"
// Nothing here publishes; it only reads, and returns what it found.
export const BOOKMARK_KINDS = Object.freeze([10003, 30003, 30001]);
const HEX = /^[a-f0-9]{64}$/;
const REF = /^(30023|34550):[a-f0-9]{64}:/;
const MAX_LISTS = 400;

const dOf = (event) => event.tags.find((t) => t[0] === "d")?.[1] ?? "";

/** Latest event of each list (a replaceable list is identified by kind + d), signature-checked and owned by `identity`. */
export function pickBookmarkLists(events, identity) {
  const latest = new Map();
  for (const event of events) {
    if (!event || event.pubkey !== identity || !BOOKMARK_KINDS.includes(event.kind)) continue;
    if (event.kind === 30001 && dOf(event) !== "bookmark") continue;
    if (!verifyNostrEvent(event)) continue;
    const key = event.kind + ":" + (event.kind === 10003 ? "" : dOf(event));
    const held = latest.get(key);
    if (!held || event.created_at > held.created_at || (event.created_at === held.created_at && event.id < held.id)) latest.set(key, event);
  }
  return [...latest.values()].sort((a, b) => b.created_at - a.created_at).slice(0, MAX_LISTS);
}

/** The notes (`e`) and long-form articles / communities (`a`) a list of tags points to. */
export function bookmarkEntries(tags) {
  const ids = new Set(),
    refs = new Set();
  for (const tag of Array.isArray(tags) ? tags : []) {
    if (!Array.isArray(tag) || typeof tag[1] !== "string") continue;
    if (tag[0] === "e" && HEX.test(tag[1])) ids.add(tag[1]);
    else if (tag[0] === "a" && REF.test(tag[1])) refs.add(tag[1]);
  }
  return { ids, refs };
}

/**
 * Read every bookmark list the person has on their relays. Public entries are always read. Private entries
 * (encrypted to the person's own key) are read only when `includePrivate` is set and the signer can decrypt:
 * a signer may ask for approval on every list, so that is a deliberate action, not a background one.
 * Result: `{ ids, refs, privateIds, privateRefs, lists, unreadable }`; private sets never overlap the public ones.
 */
export async function readBookmarks({ pool, relays, identity, signer = null, includePrivate = false, isCurrent = () => true }) {
  const events = await pool.querySync(relays, { kinds: [...BOOKMARK_KINDS], authors: [identity], limit: 500 });
  const lists = pickBookmarkLists(events, identity);
  const out = { ids: new Set(), refs: new Set(), privateIds: new Set(), privateRefs: new Set(), lists: lists.length, unreadable: 0 };
  for (const list of lists) {
    const open = bookmarkEntries(list.tags);
    open.ids.forEach((id) => out.ids.add(id));
    open.refs.forEach((ref) => out.refs.add(ref));
  }
  if (includePrivate && signer) {
    for (const list of lists) {
      if (!list.content) continue;
      if (!isCurrent()) break;
      try {
        const hidden = bookmarkEntries(await unlockList(list, identity, signer));
        hidden.ids.forEach((id) => out.privateIds.add(id));
        hidden.refs.forEach((ref) => out.privateRefs.add(ref));
      } catch {
        out.unreadable++;
      }
    }
    for (const id of out.ids) out.privateIds.delete(id);
    for (const ref of out.refs) out.privateRefs.delete(ref);
  }
  return out;
}

/**
 * What a read adds to what the person already has here. Entries they removed in OUTKAST (`dismissed`) are not
 * brought back by the next import, even if another app still lists them.
 */
export function newBookmarks(found, { ids, refs, dismissed = new Set() }) {
  const fresh = (set, have) => [...set].filter((value) => !have.has(value) && !dismissed.has(value));
  return {
    ids: fresh(found.ids, ids),
    refs: fresh(found.refs, refs),
    privateIds: fresh(found.privateIds, ids),
    privateRefs: fresh(found.privateRefs, refs),
  };
}
