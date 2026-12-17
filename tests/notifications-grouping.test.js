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
