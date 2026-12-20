import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
import { rankTrending } from "./trending.js";
const powCache = new WeakMap();
const spamScoreCache = new WeakMap();
function lastEventRef(tags) {
  if (!Array.isArray(tags)) return null;
  for (let i = tags.length - 1; i >= 0; i--) {
    const t = tags[i];
    if (t[0] === "e") return t[1] || null;
  }
  return null;
}
export function proofOfWork(event) {
  if (event && typeof event === "object" && powCache.has(event))
    return powCache.get(event);
  let result = 0;
  if (/^[a-f0-9]{64}$/.test(event?.id || "")) {
    const nonce = event.tags?.find((t) => t[0] === "nonce");
    if (
      nonce &&
      /^\d+$/.test(nonce[1] || "") &&
      /^\d+$/.test(nonce[2] || "")
    ) {
      const target = Number(nonce[2]);
      if (
        Number.isInteger(target) &&
        target >= 1 &&
        target <= 256 &&
        verifyEvent(event)
      ) {
        let bits = 0;
        for (const ch of event.id) {
          const n = parseInt(ch, 16);
          if (n === 0) bits += 4;
          else {
            bits += Math.clz32(n) - 28;
            break;
          }
        }
        if (bits >= target) result = target;
      }
    }
  }
  if (event && typeof event === "object") powCache.set(event, result);
  return result;
}
export function spamAssessment(
  event,
  { trusted = false, minimumPow = 0 } = {},
) {
  const pow = proofOfWork(event);
  if (trusted) return { hidden: false, score: 0, pow };
  let score;
  if (event && typeof event === "object" && spamScoreCache.has(event)) {
    score = spamScoreCache.get(event);
  } else {
    const text = event.content || "";
    score = 0;
    if ((text.match(/[\u200b-\u200f\u2060\ufeff]/g) || []).length >= 5)
      score += 60;
    const pTags = new Set(),
      tTags = new Set();
    for (const tag of event.tags || []) {
      if (tag[0] === "p") pTags.add(tag[1]);
      else if (tag[0] === "t") tTags.add(tag[1]);
    }
    if (pTags.size >= 12) score += 70;
    if (tTags.size >= 12) score += 60;
    if ((text.match(/https?:\/\//g) || []).length >= 8) score += 50;
    if (/(.)\1{29,}/u.test(text)) score += 50;
    if (
      /(?:airdrop|double your|guaranteed profit|send.{0,30}(?:bitcoin|btc).{0,30}(?:receive|back))/i.test(
        text,
      )
    )
      score += 55;
    // Crypto "giveaway" campaigns (December 2026, sent as replies from a fresh key each time): "Exclusive ETH
    // Giveaway… Claim now", "Check if your wallet qualifies", "Verify your on-chain activity to claim your allocation".
    else if (/(?:giveaway|claim (?:now|your)|wallet (?:qualif|check|connect)|reward pool|your allocation|verify your (?:wallet|on-?chain))/i.test(text))
      score += 45;
    // A referral link is how these campaigns are paid. Bounded on purpose: an open-ended `\S+` between "https://"
    // and the parameter backtracks quadratically on long link-like text (a 120 kB note locked the page for 7 s).
    if (/[?&](?:ref|referral|invite|aff)=/i.test(text) &&
      /https?:\/\/[^\s?#]{1,200}\?(?:[^\s#&]{0,200}&){0,10}(?:ref|referral|invite|aff)=/i.test(text))
      score += 30;
    if (["airdrop", "giveaway"].some((t) => tTags.has(t))) score += 20;
    score -= pow >= 16 ? 45 : pow >= 12 ? 25 : 0;
    if (event && typeof event === "object") spamScoreCache.set(event, score);
  }
  return { hidden: score >= 60 || pow < minimumPow, score, pow };
}
export function engagement(events, id, trusted, owner) {
  const sets = { likes: new Set(), replies: new Set(), reposts: new Set() };
  for (const e of events) {
    if (
      e.pubkey === owner ||
      (trusted && !trusted.has(e.pubkey)) ||
      lastEventRef(e.tags) !== id
    )
      continue;
    if (e.kind === 7 && e.content !== "-") sets.likes.add(e.pubkey);
    if (e.kind === 1) sets.replies.add(e.pubkey);
    if (e.kind === 6) sets.reposts.add(e.pubkey);
  }
  return sets.likes.size + sets.replies.size * 3 + sets.reposts.size * 2;
}
export function rankFeed(
  notes,
  {
    mode = "global",
    identity = null,
    follows = new Set(),
    includeIds = null,
    graph = { second: new Set(), trusted: new Set(), endorsements: new Map() },
    wot = true,
    minimumPow = 0,
    events = [],
    now = Math.floor(Date.now() / 1000),
    trendingHours = 24, getZap = () => null, isVerified = () => false, incumbents = new Set(),
  } = {},
) {
  const seen = new Set(),
    chronological = mode === "following" || mode === "wot";
  // Chronological feeds ("following", "wot") never use engagement scores, so skip indexing all interactions.
  const byTarget = chronological || mode === "trending" ? null : new Map();
  if (byTarget) {
    for (const event of events) {
      if (event.kind !== 1 && event.kind !== 6 && event.kind !== 7) continue;
      const id = lastEventRef(event.tags);
      if (!id) continue;
      let list = byTarget.get(id);
      if (!list) {
        list = [];
        byTarget.set(id, list);
      }
      list.push(event);
    }
  }
  const eligible = notes.filter((e) => {
    if (e.created_at > now + 300 || seen.has(e.id)) return false;
    seen.add(e.id);
    if (mode === "following" && !follows.has(e.pubkey) && !includeIds?.has(e.id)) return false;
    if (mode === "wot" && !graph.second.has(e.pubkey)) return false;
    if (identity && wot && !graph.trusted.has(e.pubkey)) return false;
    if (
      spamAssessment(e, {
        trusted: e.pubkey === identity || follows.has(e.pubkey),
        minimumPow,
      }).hidden
    )
      return false;
    if (mode === "trending" && now - e.created_at > trendingHours * 3600) return false;
    return true;
  });
  if (chronological)
    return eligible.sort((a, b) => b.created_at - a.created_at);
  const trustedSet = identity && wot ? graph.trusted : null;
  if (mode === "trending") return rankTrending(eligible, events, {
    now, hours: trendingHours, getZap, isVerified, incumbents,
    isAllowed: (key) => !trustedSet || trustedSet.has(key),
  }).map((row) => row.note);
  const scored = eligible
    .map((e) => {
      const activity = engagement(
        byTarget.get(e.id) || [],
        e.id,
        trustedSet,
        e.pubkey,
      );
      const age = Math.max(0, (now - e.created_at) / 3600);
      const affinity =
        e.pubkey === identity
          ? 3
          : follows.has(e.pubkey)
            ? 2
            : Math.min(2, (graph.endorsements.get(e.pubkey)?.size || 0) * 0.5);
      const score = (1 + affinity + Math.log2(1 + activity) * 2) / Math.pow(age + 2, 0.85);
      return { e, score, activity };
    })
    .sort((a, b) => b.score - a.score || b.e.created_at - a.e.created_at);
  return scored.map((x) => x.e);
}
