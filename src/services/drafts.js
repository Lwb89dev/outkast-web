import * as nip19 from "nostr-tools/nip19";
import { pollTemplate } from "./social-content.js";
import { parseEmojiTags } from "./custom-emoji.js";

export const MAX_ATTACHMENTS = 8;
export const MAX_POLL_OPTIONS = 20;
export const emptyPoll = () => ({ options: ["", ""], type: "singlechoice", ends: "" });

export function emptyDraft() {
  return { text: "", reply: null, quote: null, attachments: [], emojis: [], sensitive: false, poll: null, scheduleAt: null };
}
export function isEmptyDraft(draft) {
  return !draft.text && !draft.reply && !draft.quote && !draft.attachments?.length && !draft.poll && !draft.scheduleAt && !draft.sensitive;
}
// A draft belongs to a person and to a place: the home composer keeps its own text, and each conversation keeps
// the reply typed there, so starting a new note never carries a half-written comment along.
export const draftStorageKey = (identity, context = null) =>
  "outkast-draft:" + (identity || "guest") + (context ? ":" + context : "");
function cleanPoll(value) {
  if (!value || typeof value !== "object") return null;
  const options = (Array.isArray(value.options) ? value.options : [])
    .map((o) => String(o ?? "").slice(0, 200))
    .slice(0, MAX_POLL_OPTIONS);
  while (options.length < 2) options.push("");
  return {
    options,
    type: value.type === "multiplechoice" ? "multiplechoice" : "singlechoice",
    ends: typeof value.ends === "string" ? value.ends.slice(0, 32) : "",
  };
}
export function readDraft(storage, identity, context = null) {
  try {
    const d = JSON.parse(storage.getItem(draftStorageKey(identity, context)));
    if (!d || typeof d.text !== "string") return emptyDraft();
    return {
      text: d.text,
      emojis: parseEmojiTags((Array.isArray(d.emojis) ? d.emojis : []).map((e) => ["emoji", e?.shortcode, e?.url])),
      sensitive: d.sensitive === true,
      poll: cleanPoll(d.poll),
      scheduleAt: Number.isSafeInteger(d.scheduleAt) && d.scheduleAt > 0 ? d.scheduleAt : null,
      quote: d.quote && /^[a-f0-9]{64}$/.test(d.quote.id) && /^[a-f0-9]{64}$/.test(d.quote.pubkey)
        ? { id: d.quote.id, pubkey: d.quote.pubkey } : null,
      reply:
        d.reply &&
        /^[a-f0-9]{64}$/.test(d.reply.id) &&
        /^[a-f0-9]{64}$/.test(d.reply.pubkey)
          ? d.reply
          : null,
      attachments: Array.isArray(d.attachments)
        ? d.attachments.filter(
            (a) => typeof a.url === "string" && /^[a-f0-9]{64}$/.test(a.sha256),
          ).slice(0, MAX_ATTACHMENTS)
        : [],
    };
  } catch {
    return emptyDraft();
  }
}
export function buildNote(draft, pubkey, { relays = [] } = {}) {
  let text = draft.text.trim();
  if (draft.quote) {
    if (draft.reply || draft.poll) throw new Error("Una citazione non può essere una risposta o un sondaggio.");
    const reference = "nostr:" + nip19.neventEncode({ id: draft.quote.id, author: draft.quote.pubkey });
    text += (text ? "\n\n" : "") + reference;
  }
  if (!text) throw new Error("Scrivi qualcosa prima di pubblicare.");
  const tags = draft.sensitive ? [["content-warning", "NSFW o contenuto sensibile"]] : [];
  for (const emoji of parseEmojiTags((draft.emojis || []).map((e) => ["emoji", e.shortcode, e.url])))
    if (text.includes(`:${emoji.shortcode}:`)) tags.push(["emoji", emoji.shortcode, emoji.url]);
  if (draft.reply) {
    const note = draft.reply,
      eRefs = (note.tags || []).filter((t) => t[0] === "e" && /^[a-f0-9]{64}$/.test(t[1])),
      root = eRefs.find((t) => t[3] === "root") || eRefs.find((t) => !t[3]) || eRefs.find((t) => t[3] === "reply");
    if (root && root[1] !== note.id) {
      tags.push(
        ["e", root[1], root[2] || "", "root"],
        ["e", note.id, "", "reply"],
      );
    } else tags.push(["e", note.id, "", "root"]);
    const people = new Set([
      note.pubkey,
      ...(note.tags || []).filter((t) => t[0] === "p").map((t) => t[1]),
    ]);
    for (const p of people) if (p !== pubkey) tags.push(["p", p]);
  }
  for (const tag of new Set(
    [...text.matchAll(/(?:^|\s)#([\p{L}\p{N}_]+)/gu)].map((m) =>
      m[1].toLowerCase(),
    ),
  ))
    tags.push(["t", tag]);
  for (const match of text.matchAll(
    /nostr:((?:nevent|note|npub|nprofile)1[023456789acdefghjklmnpqrstuvwxyz]+)/g,
  ))
    try {
      const d = nip19.decode(match[1]);
      if (d.type === "nevent")
        tags.push([
          "q",
          d.data.id,
          d.data.relays?.[0] || "",
          d.data.author || "",
        ]);
      if (d.type === "note") tags.push(["q", d.data]);
      if (d.type === "npub") tags.push(["p", d.data]);
      if (d.type === "nprofile") tags.push(["p", d.data.pubkey]);
    } catch {}
  for (const media of draft.attachments)
    if (text.includes(media.url))
      tags.push([
        "imeta",
        "url " + media.url,
        "m " + media.type,
        "x " + media.sha256,
        "size " + media.size,
      ]);
  const unique = (list) =>
    list.filter((t, i, all) => all.findIndex((v) => JSON.stringify(v) === JSON.stringify(t)) === i);
  if (draft.poll) {
    if (draft.reply) throw new Error("Un sondaggio non può essere una risposta: toglilo o annulla la risposta.");
    const poll = pollTemplate(
      {
        question: text,
        options: draft.poll.options.map((o) => o.trim()).filter(Boolean).join("\n"),
        type: draft.poll.type,
        ends: draft.poll.ends,
      },
      pubkey,
      relays,
    );
    return { ...poll, tags: unique([...poll.tags, ...tags]) };
  }
  return {
    kind: 1,
    pubkey,
    created_at: Math.floor(Date.now() / 1000),
    tags: unique(tags),
    content: text,
  };
}
