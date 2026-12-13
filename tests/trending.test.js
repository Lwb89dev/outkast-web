import { test } from "node:test";
import assert from "node:assert/strict";
import { rankTrending, trendingScore } from "../src/services/trending.js";

const now = 1800000000;
let serial = 1;
const id = (n) => n.toString(16).padStart(64, "0");
const note = (pubkey = "author", age = 600, content = "note " + serial) => ({ id: id(serial++), pubkey, kind: 1, created_at: now - age, tags: [], content });
const activity = (kind, pubkey, target, extra = {}) => ({ ...note(pubkey, 10), kind, tags: [["e", target.id]], content: "+", ...extra });
const rank = (notes, events, options = {}) => rankTrending(notes, events, { now, ...options });

test("the score matches Nostrich, including a bounded sats bonus gated on two zappers", () => {
  assert.equal(trendingScore({ likes: 1, replies: 1, reposts: 1, quotes: 1, zapCount: 1, zapSats: 1000000000 }), 9);
  assert.equal(trendingScore({ zapCount: 2, zapSats: 10000 }), 13);
  assert.equal(trendingScore({ zapCount: 2, zapSats: 1 }), 7);
  assert.equal(trendingScore({ zapCount: 1, zapSats: 10000 }), 3);
});

test("distinct actors, not repeated events, determine the score; replies and quotes use separate tags", () => {
  const n = note(), reply = activity(1, "alice", n), like = activity(7, "alice", n);
  const rows = rank([n], [reply, reply, activity(1, "alice", n), like, activity(7, "alice", n),
    activity(1, "bob", n, { tags: [["q", n.id]] }), activity(6, "bob", n)]);
  assert.equal(rows[0].replies, 1);
  assert.equal(rows[0].likes, 1);
  assert.equal(rows[0].reposts, 1);
  assert.equal(rows[0].quotes, 1);
  assert.equal(rows[0].score, 6);
});

test("a root reference does not steal engagement from the actual reply target", () => {
  const root = note("root"), child = note("child");
  const reply = activity(1, "alice", child, { tags: [["e", root.id, "", "root"], ["e", child.id, "", "reply"]] });
  assert.deepEqual(rank([root, child], [reply]).map((row) => row.note.id), [child.id]);
});

test("self activity, untrusted people, withdrawn reactions and future events do not promote notes", () => {
  const n = note();
  const like = activity(7, "alice", n, { created_at: now - 20 });
  const dislike = activity(7, "alice", n, { created_at: now - 10, content: "-" });
  const deletion = { ...note("alice", 0), kind: 5, tags: [["e", like.id]] };
  assert.equal(rank([n], [activity(7, n.pubkey, n)]).length, 0);
  assert.equal(rank([n], [like], { isAllowed: () => false }).length, 0);
  assert.equal(rank([n], [like, dislike]).length, 0);
  assert.equal(rank([n], [like, deletion]).length, 0);
  assert.equal(rank([n], [activity(7, "alice", n, { created_at: now + 301 })]).length, 0);
});

test("only verified zap receipts count, distinct payers gate the sats bonus and invoices deduplicate", () => {
  const n = note(), a = activity(9735, "provider", n), b = activity(9735, "provider", n), duplicate = activity(9735, "provider", n);
  assert.equal(rank([n], [a]).length, 0);
  const valid = new Map([
    [a.id, { sender: "alice", eventId: n.id, millisats: "10000000", paymentHash: "a" }],
    [b.id, { sender: "bob", eventId: n.id, millisats: "1000000", paymentHash: "b" }],
    [duplicate.id, { sender: "alice", eventId: n.id, millisats: "10000000", paymentHash: "a" }],
  ]);
  const [row] = rank([n], [a, b, duplicate], { getZap: (id) => valid.get(id) });
  assert.equal(row.zapCount, 2);
  assert.equal(row.zapSats, 11000);
  assert.equal(row.score, 13);
});

test("one note per author, content deduplication, 1/4/24h windows and sensitive exclusions", () => {
  const a = note("alice"), b = note("alice", 800), old = note("bob", 7200), duplicate = note("eve", 600, a.content);
  const sensitive = { ...note("private"), tags: [["content-warning", "nsfw"]] };
  const events = [a, b, old, duplicate, sensitive].map((n) => activity(7, "viewer", n));
  assert.equal(rank([a, b], events).length, 1);
  assert.equal(rank([a, duplicate], events).length, 1);
  assert.equal(rank([old], events, { hours: 1 }).length, 0);
  assert.equal(rank([old], events, { hours: 4 }).length, 1);
  assert.equal(rank([sensitive], events).length, 0);
});

test("established positions break score ties; verified NIP-05 adds five without inventing engagement", () => {
  const a = note("alice"), b = note("bob");
  const events = [activity(7, "viewer", a), activity(7, "viewer", b)];
  assert.equal(rank([a, b], events, { incumbents: new Set([b.id]) })[0].note.id, b.id);
  assert.equal(rank([a, b], events, { isVerified: (key) => key === "bob" })[0].score, 6);
  assert.equal(rank([a], [], { isVerified: () => true }).length, 0);
});
