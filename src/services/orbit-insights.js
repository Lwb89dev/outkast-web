// What Orbit may say about "what is going on". Everything here is computed from events this client
// already holds, and ONLY from people inside the web of trust (me, who I follow, who they follow, who THEY
// follow). A stranger's note, and a stranger's reaction, never count: that is what stops a wave of spam
// (or a compromised-account campaign) from steering the panel, however loud it is.
import { spamAssessment } from "./feed-policy.js";
import { isSensitive } from "../lib/sensitive.js";

export const WINDOWS = [4, 12, 24]; // hours
const HOUR = 3600;
const TAG = /(?:^|[\s(])#([\p{L}\p{N}_]{2,40})/gu;
const MAX_TAGS_PER_NOTE = 6; // a note that lists a dozen hashtags is advertising, not talking

export function hashtagsOf(event) {
  const found = new Set();
  for (const tag of event.tags || [])
    if (tag[0] === "t" && typeof tag[1] === "string" && /^[\p{L}\p{N}_]{2,40}$/u.test(tag[1]))
      found.add(tag[1].toLowerCase());
  for (const match of String(event.content || "").matchAll(TAG)) found.add(match[1].toLowerCase());
  return [...found];
}

function lastEventRef(tags) {
  if (!Array.isArray(tags)) return null;
  for (let i = tags.length - 1; i >= 0; i--) {
    const t = tags[i];
    if (t[0] === "e") return t[1] || null;
  }
  return null;
}

// note id -> people inside the web who reacted, replied or reposted (the author themself never counts)
export function tractionIndex(events, isInWeb) {
  const index = new Map();
  for (const e of events) {
    if ((e.kind !== 1 && e.kind !== 6 && e.kind !== 7) || (e.kind === 7 && e.content === "-") || !isInWeb(e.pubkey)) continue;
    const id = lastEventRef(e.tags);
    if (!id) continue;
    let set = index.get(id);
    if (!set) {
      set = new Set();
      index.set(id, set);
    }
    set.add(e.pubkey);
  }
  return index;
}

// The notes of the last `hours` written by someone in the web, with their traction from the web.
export function webNotes({ notes, events, isInWeb, isHidden = () => false, hours = 24, now = Date.now() / 1000 }) {
  const since = now - hours * HOUR;
  const traction = tractionIndex(events, isInWeb);
  const out = [];
  for (const note of notes) {
    if (note.kind !== 1 || note.created_at < since || note.created_at > now + 300) continue;
    if (!isInWeb(note.pubkey) || isHidden(note) || isSensitive(note) || spamAssessment(note, { trusted: false }).hidden) continue;
    const people = [...(traction.get(note.id) || [])].filter((key) => key !== note.pubkey);
    out.push({ note, heat: people.length });
  }
  return out;
}

// Hashtags by how much the web talks about them. A tag needs company: two different people from the web,
// or at least one reaction from it.
export function trendingTags(entries, { limit = 5 } = {}) {
  const tags = new Map();
  for (const { note, heat } of entries) {
    for (const tag of hashtagsOf(note).slice(0, MAX_TAGS_PER_NOTE)) {
      const row = tags.get(tag) || { notes: 0, heat: 0, authors: new Set() };
      row.notes++;
      row.heat += heat;
      row.authors.add(note.pubkey);
      tags.set(tag, row);
    }
  }
  const score = (row) => row.notes + row.heat * 2;
  return [...tags]
    .filter(([, row]) => row.authors.size >= 2 || row.heat >= 1)
    .sort((a, b) => score(b[1]) - score(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([tag, row]) => ({ tag, notes: row.notes, people: row.authors.size, heat: row.heat }));
}

// Notes ranked by the traction they got from the web (replies count most, then reposts, then likes).
export function trendingNotes({ entries, events, isInWeb, limit = 5 }) {
  const wanted = new Set(entries.map((e) => e.note.id));
  const parts = new Map();
  for (const e of events) {
    if ((e.kind !== 1 && e.kind !== 6 && e.kind !== 7) || (e.kind === 7 && e.content === "-") || !isInWeb(e.pubkey)) continue;
    const id = lastEventRef(e.tags);
    if (!id || !wanted.has(id)) continue;
    const row = parts.get(id) || { likes: new Set(), replies: new Set(), reposts: new Set() };
    row[e.kind === 7 ? "likes" : e.kind === 6 ? "reposts" : "replies"].add(e.pubkey);
    parts.set(id, row);
  }
  return entries
    .map(({ note }) => {
      const row = parts.get(note.id);
      const likes = row ? [...row.likes].filter((k) => k !== note.pubkey).length : 0;
      const replies = row ? [...row.replies].filter((k) => k !== note.pubkey).length : 0;
      const reposts = row ? [...row.reposts].filter((k) => k !== note.pubkey).length : 0;
      return { note, likes, replies, reposts, score: likes + reposts * 2 + replies * 3 };
    })
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || b.note.created_at - a.note.created_at)
    .slice(0, limit);
}

// People worth following: inside the web but not yet followed, ranked by how much they publish (and,
// on ties, by how many of my follows already follow them).
export function recommendedPeople({ entries, follows, identity, endorsements = new Map(), limit = 5 }) {
  const rows = new Map();
  for (const { note, heat } of entries) {
    if (note.pubkey === identity || follows.has(note.pubkey)) continue;
    const row = rows.get(note.pubkey) || { posts: 0, heat: 0 };
    row.posts++;
    row.heat += heat;
    rows.set(note.pubkey, row);
  }
  return [...rows]
    .map(([key, row]) => ({ key, posts: row.posts, heat: row.heat, friends: endorsements.get(key)?.size || 0 }))
    .sort((a, b) => b.posts - a.posts || b.friends - a.friends || b.heat - a.heat || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .slice(0, limit);
}
