import { test } from "node:test";
import assert from "node:assert/strict";
import { notificationTarget } from "../src/lib/notification-target.js";
import { groupNotificationEvents } from "../src/app/notifications-page.js";

const noteA = "a".repeat(64);
const rootA = "9".repeat(64);
const alice = "1".repeat(64);
const bob = "2".repeat(64);
const carol = "3".repeat(64);

test("NIP-25 reactions and NIP-18 reposts resolve their target from the last e tag", () => {
  const reactionWithThread = {
    id: "e1".padEnd(64, "0"),
    kind: 7,
    pubkey: alice,
    content: "+",
    tags: [["e", rootA], ["e", noteA]],
  };
  const reactionDirect = {
    id: "e2".padEnd(64, "0"),
    kind: 7,
    pubkey: bob,
    content: "🔥",
    tags: [["e", noteA]],
  };
  assert.deepEqual(notificationTarget(reactionWithThread), { page: "thread", id: noteA });
  assert.deepEqual(notificationTarget(reactionDirect), { page: "thread", id: noteA });
});

test("groupNotificationEvents groups reactions, reposts and zaps per target and keeps replies individual", () => {
  const events = [
    { id: "r1".padEnd(64, "0"), kind: 7, pubkey: alice, created_at: 100, content: "+", tags: [["e", rootA], ["e", noteA]] },
    { id: "r2".padEnd(64, "0"), kind: 7, pubkey: bob, created_at: 99, content: "🔥", tags: [["e", noteA]] },
    { id: "r3".padEnd(64, "0"), kind: 7, pubkey: carol, created_at: 98, content: "+", tags: [["e", noteA]] },
    { id: "r4".padEnd(64, "0"), kind: 7, pubkey: alice, created_at: 97, content: "+", tags: [["e", noteA]] },
    { id: "rp1".padEnd(64, "0"), kind: 6, pubkey: alice, created_at: 96, content: "", tags: [["e", noteA]] },
    { id: "rp2".padEnd(64, "0"), kind: 6, pubkey: bob, created_at: 95, content: "", tags: [["e", noteA]] },
    { id: "z1".padEnd(64, "0"), kind: 9735, pubkey: "f".repeat(64), created_at: 94, content: "", tags: [["e", noteA]] },
    { id: "z2".padEnd(64, "0"), kind: 9735, pubkey: "f".repeat(64), created_at: 93, content: "", tags: [["e", noteA]] },
    { id: "z3".padEnd(64, "0"), kind: 9735, pubkey: "f".repeat(64), created_at: 92, content: "", tags: [["e", noteA]] },
    { id: "pz1".padEnd(64, "0"), kind: 9735, pubkey: "f".repeat(64), created_at: 91, content: "", tags: [] },
    { id: "pz2".padEnd(64, "0"), kind: 9735, pubkey: "f".repeat(64), created_at: 90, content: "", tags: [] },
    { id: "m1".padEnd(64, "0"), kind: 1, pubkey: alice, created_at: 89, content: "Prima risposta", tags: [["e", noteA]] },
    { id: "m2".padEnd(64, "0"), kind: 1, pubkey: bob, created_at: 88, content: "Seconda risposta", tags: [["e", noteA]] },
    { id: "c1".padEnd(64, "0"), kind: 1111, pubkey: carol, created_at: 87, content: "Commento", tags: [["e", noteA]] },
  ];
  const zaps = new Map([
    [events[6].id, { sender: alice, millisats: "21000", paymentHash: "h1", comment: "Grande!" }],
    [events[7].id, { sender: bob, millisats: "100000", paymentHash: "h2", comment: "" }],
    [events[8].id, { sender: bob, millisats: "100000", paymentHash: "h2", comment: "" }], // duplicate paymentHash
    [events[9].id, { sender: alice, millisats: "50000", paymentHash: "h3", comment: "" }],
    [events[10].id, { sender: carol, millisats: "50000", paymentHash: "h4", comment: "" }],
  ]);

  const grouped = groupNotificationEvents(events, {
    enabled: true,
    getTarget: notificationTarget,
    getZap: (id) => zaps.get(id),
  });

  // 1 reaction group + 1 repost group + 1 note-zap group + 1 profile-zap group + 2 replies + 1 comment = 7 rows
  assert.equal(grouped.length, 7);

  const reactions = grouped.find((g) => g.id === `7:${noteA}`);
  assert.deepEqual(reactions.actors, [alice, bob, carol]);
  assert.equal(reactions.events.length, 4);
  assert.equal(reactions.reactions[0].label, "❤️");
  assert.equal(reactions.reactions[0].count, 3);
  assert.equal(reactions.reactions[1].label, "🔥");
  assert.equal(reactions.reactions[1].count, 1);

  const reposts = grouped.find((g) => g.id === `6:${noteA}`);
  assert.deepEqual(reposts.actors, [alice, bob]);
  assert.equal(reposts.events.length, 2);

  const noteZaps = grouped.find((g) => g.id === `9735:${noteA}`);
  assert.deepEqual(noteZaps.actors, [alice, bob]);
  assert.equal(noteZaps.totalMillisats, 121000n);
  assert.equal(noteZaps.zapComments.length, 1);
  assert.equal(noteZaps.zapComments[0].comment, "Grande!");

  const profileZaps = grouped.find((g) => g.id === "9735:profile");
  assert.deepEqual(profileZaps.actors, [alice, carol]);
  assert.equal(profileZaps.totalMillisats, 100000n);

  const ungrouped = groupNotificationEvents(events, {
    enabled: false,
    getTarget: notificationTarget,
    getZap: (id) => zaps.get(id),
  });
  assert.equal(ungrouped.length, events.length);
});

test("notification filters give each kind its own budget and add quotes of own notes", async () => {
  const { notificationFilters } = await import("../src/services/notification-feed.js");
  const me = "4".repeat(64);
  const filters = notificationFilters(me);
  // One filter per kind: a relay applies `limit` per filter, so reactions can no longer crowd out replies and zaps.
  for (const kind of [1, 6, 7, 1111, 4550, 9735]) {
    const f = filters.filter((x) => x.kinds.includes(kind));
    assert.equal(f.length, 1, `kind ${kind}`);
    assert.deepEqual(f[0].kinds, [kind]);
    assert.deepEqual(f[0]["#p"], [me]);
    assert.ok(f[0].limit >= 50);
  }
  assert.ok(!filters.some((f) => f["#q"]));
  const withQuotes = notificationFilters(me, [noteA, noteA, "not-an-id"]);
  assert.deepEqual(withQuotes.at(-1), { kinds: [1, 1111], "#q": [noteA], limit: 100 });

});

test("the notification window shows one uniform stretch of time and load older only appends", async () => {
  const { notificationFilters, createNotificationWindow } = await import("../src/services/notification-feed.js");
  const me = "4".repeat(64);
  const filters = notificationFilters(me).map((f) => ({ ...f, limit: f.kinds[0] === 7 ? 3 : f.kinds[0] === 1 ? 4 : f.limit }));
  let n = 0;
  const ev = (kind, created_at) => ({ id: String(++n).padStart(64, "0"), kind, created_at, pubkey: alice, content: "", tags: [["p", me]] });
  // The relay: reactions are frequent (t=100..90), mentions rare (t=100, 70, 40, 10, 5).
  const relayEvents = [
    ...[100, 98, 96, 94, 92, 90].map((t) => ev(7, t)),
    ...[100, 70, 40, 10, 5].map((t) => ev(1, t)),
  ];
  const queries = [];
  const pool = {
    querySync: async (urls, filter) => {
      queries.push(filter);
      return relayEvents
        .filter((e) => filter.kinds.includes(e.kind) && e.created_at <= (filter.until ?? Infinity))
        .sort((x, y) => y.created_at - x.created_at)
        .slice(0, filter.limit);
    },
  };
  const delivered = [];
  const win = createNotificationWindow({ pool, getRelays: () => ["wss://r"], filters, onEvent: (e) => delivered.push(e) });
  // First load: each filter's own limit, as a relay would answer the live REQ.
  for (const f of filters) for (const e of await pool.querySync([], f)) win.remember(e);
  queries.length = 0;
  assert.equal(win.settled(), false);
  win.settle();
  assert.equal(win.settled(), true);
  // Reactions only reach t=96, so the mixed list stops there instead of showing a lone mention from t=10.
  assert.equal(win.horizon(), 96);
  assert.equal(win.horizon([1]), 10);
  // A live event never moves a settled horizon.
  win.remember(ev(7, 200));
  assert.equal(win.horizon(), 96);

  const page = await win.more();
  assert.ok(queries.some((q) => q.kinds[0] === 7 && q.until === 96));
  assert.ok(queries.some((q) => q.kinds[0] === 1 && q.until === 10));
  assert.ok(delivered.every((e) => e.created_at <= 96), "older pages only add older events");
  assert.equal(page.hasMore, true);
  assert.equal(win.horizon(), 92);
  // Fewer events than the limit: every kind is complete and nothing more is hidden.
  const last = await win.more();
  assert.equal(last.hasMore, false);
  assert.equal(win.horizon(), 0);
});

test("unverified zaps are grouped apart from verified ones and never summed with them", () => {
  const zap = (id, verified) => ({ id: id.padEnd(64, "0"), kind: 9735, pubkey: "f".repeat(64), created_at: 1, content: "", tags: [["e", noteA]], verified });
  const events = [zap("v1", true), zap("u1", false), zap("u2", false)];
  const zaps = new Map(events.map((e, i) => [e.id, { sender: [alice, bob, carol][i], millisats: "1000", paymentHash: e.id, verified: e.verified }]));
  const groups = groupNotificationEvents(events, { getTarget: notificationTarget, getZap: (id) => zaps.get(id) });
  assert.equal(groups.length, 2);
  const verified = groups.find((g) => !g.unverified), unverified = groups.find((g) => g.unverified);
  assert.equal(verified.totalMillisats, 1000n);
  assert.equal(unverified.totalMillisats, 2000n);
  assert.deepEqual(unverified.actors, [bob, carol]);
});

test("the notification store keeps the newest events when relays send newest first and it overflows", async () => {
  const { NewestEventMap } = await import("../src/lib/bounded-collections.js");
  const store = new NewestEventMap(100, 10);
  // Two relays, each newest first: the second one reaches much further back in time.
  for (const t of [...Array(80).keys()].map((i) => 10_000 - i)) store.set(`a${t}`, { created_at: t });
  for (const t of [...Array(200).keys()].map((i) => 9_000 - i)) store.set(`b${t}`, { created_at: t });
  assert.ok(store.size <= 110);
  const times = [...store.values()].map((e) => e.created_at);
  // All 80 recent ones survive; only the oldest are dropped.
  for (let i = 0; i < 80; i++) assert.ok(store.has(`a${10_000 - i}`), `recent ${i}`);
  assert.ok(Math.min(...times) > 9_000 - 200);
});

test("replies to the person's own notes are notifications even with thread mentions off", async () => {
  const { includeNotification } = await import("../src/services/notification-policy.js");
  const { nip19 } = await import("nostr-tools");
  const me = "4".repeat(64), mine = "5".repeat(64), theirs = "6".repeat(64), root = "7".repeat(64);
  const off = { threadMentions: false }, on = { threadMentions: true };
  const reply = (tags, content = "risposta") => ({ id: "8".repeat(64), kind: 1, pubkey: alice, content, tags: [...tags, ["p", me]] });
  const isMine = (id) => id === mine;
  // A reply to one of my notes: its text never names me, and it must still reach me.
  assert.equal(includeNotification(reply([["e", root, "", "root"], ["e", mine, "", "reply"]]), me, off, { isMine }), true);
  // The same, recognised from the author NIP-10 puts in the e tag, before my notes are known.
  assert.equal(includeNotification(reply([["e", theirs, "", "reply", me]]), me, off), true);
  // A reply in somebody else's thread that only inherited my p tag: the preference decides.
  const inherited = reply([["e", root, "", "root"], ["e", theirs, "", "reply"]]);
  assert.equal(includeNotification(inherited, me, off, { isMine }), false);
  assert.equal(includeNotification(inherited, me, on, { isMine }), true);
  // Named in the text: always.
  assert.equal(includeNotification(reply([["e", theirs, "", "reply"]], "ciao nostr:" + nip19.npubEncode(me)), me, off, { isMine }), true);
  // Plain mentions, other kinds and my own events.
  assert.equal(includeNotification(reply([]), me, off), true);
  assert.equal(includeNotification({ ...reply([]), kind: 7 }, me, off), true);
  assert.equal(includeNotification({ ...reply([]), pubkey: me }, me, on), false);
});

test("notifications are also asked of the big relays and zap relays the person does not already use", async () => {
  const { notificationExtras, NOTIFICATION_RELAYS, ZAP_RELAYS } = await import("../src/services/notification-feed.js");
  const mine = ["wss://nostr.wine", "wss://relay.damus.io/"];
  const { all, zaps } = notificationExtras(mine);
  assert.deepEqual(all, NOTIFICATION_RELAYS.filter((u) => u !== "wss://relay.damus.io"));
  assert.ok(!zaps.includes("wss://relay.primal.net"), "primal is already asked for every kind");
  assert.ok(zaps.every((u) => ZAP_RELAYS.includes(u)));
  assert.deepEqual(notificationExtras([...NOTIFICATION_RELAYS, ...ZAP_RELAYS]), { all: [], zaps: [] });
});

test("crypto giveaway replies from strangers stay out of notifications; the same text from a follow does not", async () => {
  const { includeNotification } = await import("../src/services/notification-policy.js");
  const { spamAssessment } = await import("../src/services/feed-policy.js");
  const me = "a".repeat(64);
  const reply = (content, tags = []) => ({ kind: 1, pubkey: "b".repeat(64), content, created_at: 1, tags: [["e", "c".repeat(64), "", "reply", me], ["p", me], ...tags] });
  const spam = [
    reply("🎁 Exclusive ETH Giveaway:\nInstant check for active Ethereum wallets.\n\nClaim now:\nhttps://ai.evmnest.example/?ref=4a4krc", [["t", "crypto"], ["t", "airdrop"]]),
    reply("🎁 Exclusive ETH Giveaway:\nCheck if your wallet qualifies for the latest reward pool.\n\nScan wallet:\nhttps://ai.evmnest.example/?ref=kblwhj"),
    reply("🪂 Live ETH Airdrop!\nVerify your on-chain activity to claim your allocation.\n\nVerify here:\nhttps://ai.evmnest.example/?ref=3phes2"),
  ];
  const fine = [
    reply("Interesting project! Consider security and user privacy thoroughly. Good luck with your development!"),
    reply("I ran a giveaway at my bakery last week, it went great"),
    reply("Here is the docs link https://example.org/page?lang=it"),
  ];
  const stranger = (e) => spamAssessment(e, { trusted: false }).hidden;
  for (const e of spam) assert.equal(includeNotification(e, me, { threadMentions: true }, { isSpam: stranger }), false, e.content);
  for (const e of fine) assert.equal(includeNotification(e, me, { threadMentions: true }, { isSpam: stranger }), true, e.content);
  const friend = (e) => spamAssessment(e, { trusted: true }).hidden;
  assert.equal(includeNotification(spam[0], me, { threadMentions: true }, { isSpam: friend }), true);
  // A reaction carries no text to judge.
  assert.equal(includeNotification({ kind: 7, pubkey: "b".repeat(64), content: "+", tags: [] }, me, {}, { isSpam: () => true }), true);
});
