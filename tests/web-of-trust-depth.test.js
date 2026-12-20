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

test("contact lists load from a few calm relays, a couple of blocks at a time, once, after notifications", async () => {
  const { graphRelays, GRAPH_RELAYS } = await import("../src/services/social-graph.js");
  const { markRelayBusy } = await import("../src/services/guarded-socket.js");
  const relays = ["wss://a.example", "wss://b.example", "wss://busy.example", "wss://c.example", "wss://d.example", "wss://e.example"];
  markRelayBusy("wss://busy.example/");
  const chosen = graphRelays(relays);
  assert.equal(chosen.length, GRAPH_RELAYS);
  assert.ok(!chosen.includes("wss://busy.example"), "a relay that asked us to slow down is skipped");

  const people = Array.from({ length: 450 }, () => person().pub);
  let open = 0, peak = 0, opened = 0;
  const pool = {
    subscribeMany(urls, filter, handlers) {
      assert.ok(urls.length <= GRAPH_RELAYS);
      opened++;
      open++;
      peak = Math.max(peak, open);
      setTimeout(() => handlers.oneose(), 5);
      return { close() { open--; } };
    },
  };
  let release;
  const ready = new Promise((resolve) => (release = resolve));
  const trust = createTrustGraph({ pool, getRelays: () => relays, ready: () => ready });
  trust.start(me.pub, people, 1);
  // Asked again with the same follows (every contact-list event and EOSE do): nothing restarts.
  trust.start(me.pub, [...people].reverse(), 1);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(opened, 0, "nothing is downloaded before notifications are in");
  release();
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(opened >= 5, true, "all five blocks of the first ring were asked for");
  assert.ok(peak <= 2, `at most two blocks at a time (saw ${peak})`);
  trust.stop();
});
