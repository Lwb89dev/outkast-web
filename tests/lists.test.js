import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateSecretKey,
  getPublicKey,
  nip44,
  nip04,
  nip19,
} from "nostr-tools";
import {
  unlockList,
  listTemplate,
  listIds,
} from "../src/services/private-lists.js";
const key = generateSecretKey(),
  identity = getPublicKey(key),
  conversation = nip44.getConversationKey(key, identity);
const signer = {
  nip44: {
    encrypt: async (p, s) => nip44.encrypt(s, conversation),
    decrypt: async (p, s) => nip44.decrypt(s, conversation),
  },
  nip04: { decrypt: (p, s) => nip04.decrypt(key, p, s) },
};
test("private lists preserve unknown entries, remove managed entries and reencrypt new values", async () => {
  const privateTags = [
      ["word", "private word"],
      ["p", "ab".repeat(32)],
    ],
    existing = {
      created_at: 100,
      tags: [
        ["t", "topic"],
        ["p", "cd".repeat(32)],
      ],
      content: nip44.encrypt(JSON.stringify(privateTags), conversation),
    };
  assert.deepEqual(await unlockList(existing, identity, signer), privateTags);
  const next = await listTemplate({
    kind: 10000,
    type: "p",
    publicIds: ["ef".repeat(32)],
    privateIds: ["12".repeat(32)],
    existing,
    privateTags,
    identity,
    signer,
  });
  assert.deepEqual(next.tags, [
    ["t", "topic"],
    ["p", "ef".repeat(32)],
  ]);
  assert.ok(!next.content.includes("private word"));
  assert.deepEqual(await unlockList(next, identity, signer), [
    ["word", "private word"],
    ["p", "12".repeat(32)],
  ]);
});
test("legacy encrypted lists can be unlocked and invalid ciphertext never becomes an empty list", async () => {
  const content = await nip04.encrypt(
    key,
    identity,
    JSON.stringify([["p", "ab".repeat(32)]]),
  );
  assert.deepEqual(await unlockList({ content }, identity, signer), [
    ["p", "ab".repeat(32)],
  ]);
  await assert.rejects(unlockList({ content: "invalid" }, identity, signer));
});
test("list editing accepts public references and rejects nsec", () => {
  assert.deepEqual(listIds(nip19.npubEncode(identity), "p"), [identity]);
  assert.throws(() => listIds(nip19.nsecEncode(key), "p"));
  assert.throws(() => listIds("javascript:alert(1)", "e"));
});

test("saved articles and communities accept naddr without dropping note bookmarks", async () => {
  const address = `30023:${identity}:post`;
  assert.deepEqual(
    listIds(
      nip19.naddrEncode({ kind: 30023, pubkey: identity, identifier: "post" }),
      "a",
    ),
    [address],
  );
  const next = await listTemplate({
    kind: 10003,
    type: "a",
    publicIds: [address],
    privateIds: [],
    existing: { tags: [["e", "ab".repeat(32)]], content: "" },
    privateTags: [],
    identity,
    signer,
  });
  assert.ok(next.tags.some((t) => t[0] === "e"));
  assert.ok(next.tags.some((t) => t[0] === "a" && t[1] === address));
});
