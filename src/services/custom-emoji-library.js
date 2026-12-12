import { publicNetworkUrl } from "../lib/safe-url.js";
import { verifyNostrEvent } from "../lib/event-verification.js";
import {
  EMOJI_LIST_KIND, EMOJI_PACK_KIND, MAX_EMOJI, emojiListTemplate, isNewShortcode, packAddresses, parseEmojiTags,
} from "./custom-emoji.js";

// The person's emoji library: reads their list and the packs it points at, and edits the list. It is only needed
// once the reaction picker opens, so it lives apart from the helpers in custom-emoji.js that the notification list
// and the picker's markup use, and stays out of the startup bundle.
const newest = (events, valid) =>
  events.filter(valid).sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id))[0] || null;

export function createCustomEmoji({ pool, getRelays, getIdentity, publish, storage = globalThis.localStorage }) {
  let queue = Promise.resolve();
  const key = () => "outkast-custom-emoji:" + (getIdentity() || "guest");
  const cached = () => {
    try {
      return parseEmojiTags(JSON.parse(storage.getItem(key())).map((e) => ["emoji", e.shortcode, e.url]));
    } catch {
      return [];
    }
  };
  const remember = (list) => {
    try {
      storage.setItem(key(), JSON.stringify(list));
    } catch {}
  };
  async function latestList(identity) {
    const events = await pool.querySync(getRelays(), { kinds: [EMOJI_LIST_KIND], authors: [identity], limit: 10 });
    return newest(events, (e) => e.kind === EMOJI_LIST_KIND && e.pubkey === identity && verifyNostrEvent(e));
  }
  async function packEmoji(list) {
    const out = [];
    await Promise.all(
      packAddresses(list?.tags).map(async (address) => {
        const [, author, ...name] = address.split(":");
        try {
          const events = await pool.querySync(getRelays(), { kinds: [EMOJI_PACK_KIND], authors: [author], "#d": [name.join(":")], limit: 5 });
          const pack = newest(events, (e) => e.kind === EMOJI_PACK_KIND && e.pubkey === author && verifyNostrEvent(e));
          if (pack) out.push(...parseEmojiTags(pack.tags));
        } catch {}
      }),
    );
    return out;
  }
  const merge = (...lists) => {
    const seen = new Set();
    return lists.flat().filter((e) => !seen.has(e.shortcode) && seen.add(e.shortcode)).slice(0, MAX_EMOJI);
  };
  return {
    cached,
    /** Own emoji first, then those of the packs the list links to; remembered here for the next visit. */
    async load() {
      const identity = getIdentity();
      if (!identity) return [];
      const list = await latestList(identity);
      if (identity !== getIdentity()) return [];
      const all = merge(parseEmojiTags(list?.tags), await packEmoji(list), cached());
      remember(all);
      return all;
    },
    add({ shortcode, url }) {
      return this._change({ add: { shortcode, url } });
    },
    remove(shortcode) {
      return this._change({ remove: shortcode });
    },
    _change(change) {
      const identity = getIdentity();
      if (!identity) return Promise.reject(new Error("Connetti la tua identità."));
      if (change.add) {
        const safe = publicNetworkUrl(String(change.add.url || "").trim());
        if (!isNewShortcode(change.add.shortcode)) return Promise.reject(new Error("Il nome può avere solo lettere, numeri e _ (massimo 32 caratteri)."));
        if (!safe) return Promise.reject(new Error("Serve l’indirizzo https di un’immagine pubblica."));
        change = { add: { shortcode: change.add.shortcode, url: safe } };
      }
      const work = async () => {
        const existing = await latestList(identity); // never overwrite what another app added since
        if (identity !== getIdentity()) throw new Error("Sessione cambiata.");
        const template = emojiListTemplate(existing, change);
        template.pubkey = identity;
        template.created_at = Math.max(Math.floor(Date.now() / 1000), (existing?.created_at || 0) + 1);
        await publish(template);
        const own = parseEmojiTags(template.tags);
        const kept = cached().filter((e) => e.shortcode !== change.remove && e.shortcode !== change.add?.shortcode);
        const all = merge(own, kept);
        remember(all);
        return all;
      };
      const job = queue.then(work);
      queue = job.catch(() => {});
      return job;
    },
  };
}
