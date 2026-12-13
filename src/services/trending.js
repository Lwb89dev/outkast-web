import { isSensitive } from "../lib/sensitive.js";

export const TRENDING_WINDOWS = [1, 4, 24];
const SATS_STEPS = [1, 10, 100, 500, 1000, 5000, 10000];
// nostrich.org's score: distinct zappers ×3, amplifications ×2, quotes
// another ×1, replies ×2, reactions ×1. Sats add at most seven points,
// and only after two different people have zapped.
export function trendingScore({ replies = 0, reposts = 0, quotes = 0, likes = 0, zapCount = 0, zapSats = 0 }) {
  return zapCount * 3 + reposts * 2 + quotes + replies * 2 + likes
    + (zapCount >= 2 ? SATS_STEPS.filter((step) => zapSats >= step).length : 0);
}
const targetOf = (event) => {
  const refs = (event.tags || []).filter((t) => t[0] === "e");
  return refs.find((t) => t[3] === "reply")?.[1] || refs.at(-1)?.[1];
};

export function rankTrending(notes, events, { hours = 24, now = Date.now() / 1000,
  isAllowed = () => true, getZap = () => null, isVerified = () => false,
  incumbents = new Set(), limit = 40,
} = {}) {
  const since = now - hours * 3600;
  const all = [...events], deleted = new Set();
  for (const event of all) if (event.kind === 5 && event.created_at <= now + 300)
    for (const tag of event.tags || []) if (tag[0] === "e") deleted.add(event.pubkey + ":" + tag[1]);
  const candidates = new Map(notes.filter((note) => note.kind === 1 && note.created_at >= since && note.created_at <= now + 300
    && !isSensitive(note) && !deleted.has(note.pubkey + ":" + note.id)).map((note) => [note.id, note]));
  const counts = new Map([...candidates.keys()].map((id) => [id, {
    replies: new Set(), reposts: new Set(), quotes: new Set(), likes: new Map(), zappers: new Set(), zapSats: 0,
  }]));
  const seen = new Set(), invoices = new Set();
  for (const event of all) {
    if (seen.has(event.id) || event.created_at < since || event.created_at > now + 300 || deleted.has(event.pubkey + ":" + event.id)) continue;
    seen.add(event.id);
    if (![1, 6, 7, 9735].includes(event.kind)) continue;
    const receipt = event.kind === 9735 ? getZap(event.id) : null;
    if (event.kind === 9735 && !receipt) continue;
    const actor = receipt?.sender || event.pubkey;
    if (!isAllowed(actor)) continue;
    const primary = receipt?.eventId || targetOf(event);
    const quotes = event.kind === 1 ? event.tags.filter((t) => t[0] === "q").map((t) => t[1]) : [];
    const targets = new Set(primary && candidates.has(primary) ? [primary] : quotes);
    for (const id of targets) {
      const note = candidates.get(id), row = counts.get(id);
      if (!row || actor === note.pubkey || event.created_at < note.created_at - 300) continue;
      if (receipt) {
        if (!receipt.paymentHash || invoices.has(receipt.paymentHash)) continue;
        invoices.add(receipt.paymentHash);
        const sats = Number(BigInt(receipt.millisats) / 1000n);
        if (!Number.isSafeInteger(sats) || sats <= 0) continue;
        row.zappers.add(actor); row.zapSats += sats;
      } else if (event.kind === 7) {
        const held = row.likes.get(actor);
        if (!held || event.created_at > held.created_at || (event.created_at === held.created_at && event.id < held.id)) row.likes.set(actor, event);
      } else if (event.kind === 6 || quotes.includes(id)) {
        row.reposts.add(actor);
        if (quotes.includes(id)) row.quotes.add(actor);
      } else row.replies.add(actor);
    }
  }
  const ranked = [...candidates.values()].map((note) => {
    const row = counts.get(note.id);
    const result = { note, replies: row.replies.size, reposts: row.reposts.size, quotes: row.quotes.size,
      likes: [...row.likes.values()].filter((e) => e.content !== "-").length,
      zapCount: row.zappers.size, zapSats: row.zapSats };
    const activity = trendingScore(result);
    return { ...result, activity, score: activity + (activity && isVerified(note.pubkey) ? 5 : 0) };
  }).filter((row) => row.activity > 0);
  ranked.sort((a, b) => b.score - a.score || Number(incumbents.has(b.note.id)) - Number(incumbents.has(a.note.id)) || a.note.id.localeCompare(b.note.id));
  const authors = new Set(), content = new Set();
  return ranked.filter(({ note }) => {
    const signature = note.content.trim().toLowerCase().replace(/\s+/g, " ");
    if (authors.has(note.pubkey) || content.has(signature)) return false;
    authors.add(note.pubkey); content.add(signature); return true;
  }).slice(0, limit);
}
