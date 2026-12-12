import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSecretKey, getPublicKey, finalizeEvent } from "nostr-tools";
import {
  buildTrust,
  buildWide,
  createWideCounter,
  createTrustGraph,
  withinWeb,
} from "../src/services/social-graph.js";
import {
  webNotes,
  trendingTags,
  trendingNotes,
  recommendedPeople,
  hashtagsOf,
} from "../src/services/orbit-insights.js";

const now = Math.floor(Date.now() / 1000);
const person = () => {
  const key = generateSecretKey();
  return { key, pub: getPublicKey(key) };
};
const follows = (who, ...others) =>
  finalizeEvent({ kind: 3, created_at: now, tags: others.map((o) => ["p", o.pub]), content: "" }, who.key);
const note = (who, content, at = now - 60, tags = []) =>
  finalizeEvent({ kind: 1, created_at: at, tags, content }, who.key);
const like = (who, target) =>
  finalizeEvent({ kind: 7, created_at: now, tags: [["e", target.id], ["p", target.pubkey]], content: "+" }, who.key);

// me -> friend -> friendOfFriend -> distant -> stranger (level 4: outside the web)
const me = person(), friend = person(), fof = person(), distant = person(), stranger = person();

test("the web reaches exactly three levels: follows, their follows, and THEIR follows", () => {
  const graph = buildTrust(me.pub, [friend.pub], [follows(friend, fof)]);
  assert.equal(graph.second.has(fof.pub), true);
  const third = buildWide(graph, me.pub, [follows(fof, distant), follows(distant, stranger)]);
  assert.equal(third.has(distant.pub), true, "follows of follows of follows are inside");
  assert.equal(third.has(stranger.pub), false, "a fourth hop is not");
  assert.equal(third.has(me.pub), false);
  assert.equal(third.has(friend.pub) || third.has(fof.pub), false, "closer levels are not repeated");
  graph.third = third;
  for (const p of [me, friend, fof, distant]) assert.equal(withinWeb(graph, p.pub), true);
  assert.equal(withinWeb(graph, stranger.pub), false);
});

test("a contact list only counts if its author really is on the second level", () => {
  const graph = buildTrust(me.pub, [friend.pub], [follows(friend, fof)]);
  // `stranger` follows `distant` but is not in the web, so that list is ignored.
  assert.equal(buildWide(graph, me.pub, [follows(stranger, distant)]).has(distant.pub), false);
});

test("the counter reads each author once, caps its memory and honours the endorsement minimum", () => {
  const counter = createWideCounter();
  const list = follows(fof, distant);
  assert.equal(counter.add(list), true);
  assert.equal(counter.add(list), false, "the same author is never counted twice");
  const graph = buildTrust(me.pub, [friend.pub], [follows(friend, fof)]);
  assert.equal(counter.members(graph, me.pub, 1).has(distant.pub), true);
  assert.equal(counter.members(graph, me.pub, 2).has(distant.pub), false);
});

test("the trust graph widens after the first ring loads and never blocks it", async () => {
  const lists = new Map([
    [friend.pub, follows(friend, fof)],
    [fof.pub, follows(fof, distant)],
  ]);
  const requests = [];
  const pool = {
    subscribeMany(relays, filter, handlers) {
      requests.push(filter);
      queueMicrotask(() => {
        for (const author of filter.authors || []) if (lists.has(author)) handlers.onevent(lists.get(author));
        handlers.oneose();
      });
      return { close() {} };
    },
  };
  let wide = 0;
  const trust = createTrustGraph({ pool, getRelays: () => ["wss://relay.example.org"], onWide: () => wide++ });
  trust.start(me.pub, [friend.pub], 1);
  await new Promise((r) => setTimeout(r, 1900));
  assert.equal(trust.graph.second.has(fof.pub), true);
  assert.equal(trust.graph.third.has(distant.pub), true);
  assert.ok(wide >= 1);
  assert.ok(requests.some((f) => f.authors?.includes(fof.pub)), "level-2 lists were requested");
  trust.stop();
  assert.equal(trust.graph.third.size, 0, "stopping forgets the web");
});

// --- Orbit: spam outside the web cannot steer what is "trending" ------------------------------------------
const inWeb = (people) => (key) => people.some((p) => p.pub === key);

test("hashtags and notes pushed by strangers never show up, however many there are", () => {
  const spam = Array.from({ length: 30 }, () => person());
  const spamNotes = spam.map((p) => note(p, "FREE BTC airdrop #bitcoinhack #bitcoinhack http://x.example"));
  const good = [note(friend, "Una cena bellissima #cena"), note(fof, "Anche io, #cena è sempre bella")];
  const events = [...spamNotes, ...good, ...spam.map((p, i) => like(p, spamNotes[i]))];
  const isInWeb = inWeb([me, friend, fof]);
  const entries = webNotes({ notes: events.filter((e) => e.kind === 1), events, isInWeb });
  assert.deepEqual(trendingTags(entries).map((t) => t.tag), ["cena"]);
  assert.deepEqual(entries.map((e) => e.note.id).sort(), good.map((n) => n.id).sort());
});

test("traction is only counted from people inside the web, and per time window", () => {
  const old = note(friend, "vecchia #vecchia", now - 20 * 3600);
  const recent = note(friend, "recente #recente", now - 600);
  const liked = note(fof, "Nota apprezzata", now - 900);
  const outsiders = Array.from({ length: 10 }, () => person());
  const events = [old, recent, liked, like(friend, liked), ...outsiders.map((p) => like(p, recent))];
  const isInWeb = inWeb([me, friend, fof]);
  const four = webNotes({ notes: events.filter((e) => e.kind === 1), events, isInWeb, hours: 4 });
  assert.equal(four.some((e) => e.note.id === old.id), false, "outside the 4 hour window");
  const day = webNotes({ notes: events.filter((e) => e.kind === 1), events, isInWeb, hours: 24 });
  assert.equal(day.some((e) => e.note.id === old.id), true);
  const top = trendingNotes({ entries: four, events, isInWeb });
  assert.deepEqual(top.map((row) => row.note.id), [liked.id], "ten likes from strangers count for nothing");
  assert.equal(top[0].likes, 1);
});

test("recommendations are people in the web I do not follow yet, most active first", () => {
  const busy = person(), quiet = person(), already = person();
  const notes = [
    note(busy, "uno"), note(busy, "due", now - 100), note(busy, "tre", now - 200),
    note(quiet, "solo uno"), note(already, "gia' seguito"), note(me, "mio"),
  ];
  const isInWeb = inWeb([me, busy, quiet, already]);
  const entries = webNotes({ notes, events: notes, isInWeb });
  const ranked = recommendedPeople({ entries, follows: new Set([already.pub]), identity: me.pub });
  assert.deepEqual(ranked.map((r) => r.key), [busy.pub, quiet.pub]);
  assert.equal(ranked[0].posts, 3);
});

test("a note that lists a dozen hashtags is not allowed to make them trend", () => {
  const tags = Array.from({ length: 14 }, (_, i) => ["t", "spam" + i]);
  const entries = webNotes({
    notes: [note(friend, "ciao", now - 60, tags), note(fof, "ciao", now - 50, tags)],
    events: [],
    isInWeb: inWeb([friend, fof]),
  });
  assert.equal(entries.length, 0, "flagged as spam by the existing policy");
  assert.deepEqual(hashtagsOf({ tags: [["t", "Nostr"]], content: "#Nostr e #altro" }).sort(), ["altro", "nostr"]);
});
