import { test } from "node:test";
import assert from "node:assert/strict";
import { finalizeEvent, generateSecretKey, getPublicKey, nip44 } from "nostr-tools";
import { bookmarkEntries, newBookmarks, pickBookmarkLists, readBookmarks } from "../src/services/bookmark-import.js";

const sk = generateSecretKey();
const me = getPublicKey(sk);
const other = generateSecretKey();
const hex = (n) => n.toString(16).padStart(64, "0");
const article = `30023:${me}:my-post`;
const sign = (key, kind, tags, content = "", created_at = 1_700_000_000) => finalizeEvent({ kind, tags, content, created_at }, key);
const signer = {
  nip44: {
    decrypt: async (peer, text) => nip44.decrypt(text, nip44.getConversationKey(sk, peer)),
    encrypt: async (peer, text) => nip44.encrypt(text, nip44.getConversationKey(sk, peer)),
  },
};
const poolWith = (events) => ({ querySync: async () => events });

test("bookmarkEntries keeps note ids and article/community addresses, nothing else", () => {
  const { ids, refs } = bookmarkEntries([
    ["e", hex(1)],
    ["e", "not-hex"],
    ["a", article],
    ["a", `31923:${me}:event`], // a kind OUTKAST cannot show
    ["t", "bitcoin"],
    ["r", "https://example.org"],
    "garbage",
    ["e"],
  ]);
  assert.deepEqual([...ids], [hex(1)]);
  assert.deepEqual([...refs], [article]);
});

test("every list shape is read, the newest version of each wins, strangers and forged events are ignored", () => {
  const forged = { ...sign(sk, 10003, [["e", hex(9)]]), tags: [["e", hex(9)], ["e", hex(10)]] };
  const events = [
    sign(sk, 10003, [["e", hex(1)]], "", 100),
    sign(sk, 10003, [["e", hex(2)]], "", 200), // newer standard list replaces the older one
    sign(sk, 30003, [["d", "reading"], ["e", hex(3)]], "", 100),
    sign(sk, 30003, [["d", "recipes"], ["e", hex(4)], ["a", article]], "", 100),
    sign(sk, 30001, [["d", "bookmark"], ["e", hex(5)]], "", 100),
    sign(sk, 30001, [["d", "something-else"], ["e", hex(6)]], "", 100), // not a bookmark list
    sign(other, 10003, [["e", hex(7)]], "", 100), // someone else's list
    forged,
  ];
  const lists = pickBookmarkLists(events, me);
  assert.equal(lists.length, 4);
  const all = new Set(lists.flatMap((l) => [...bookmarkEntries(l.tags).ids]));
  assert.deepEqual([...all].sort(), [hex(2), hex(3), hex(4), hex(5)].sort());
});

test("readBookmarks gathers public entries without touching the signer", async () => {
  const pool = poolWith([sign(sk, 10003, [["e", hex(1)], ["a", article]]), sign(sk, 30003, [["d", "x"], ["e", hex(2)]])]);
  let asked = false;
  const spy = { nip44: { decrypt: async () => { asked = true; return "[]"; } } };
  const found = await readBookmarks({ pool, relays: ["wss://r"], identity: me, signer: spy });
  assert.deepEqual([...found.ids].sort(), [hex(1), hex(2)].sort());
  assert.deepEqual([...found.refs], [article]);
  assert.equal(found.privateIds.size, 0);
  assert.equal(asked, false, "private entries are only read when asked for");
});

test("private entries are decrypted on request, never duplicate public ones, and unreadable lists are counted", async () => {
  const secret = JSON.stringify([["e", hex(20)], ["e", hex(1)], ["a", article]]);
  const pool = poolWith([
    sign(sk, 10003, [["e", hex(1)]], await signer.nip44.encrypt(me, secret)),
    sign(sk, 30003, [["d", "broken"]], "this is not ciphertext"),
  ]);
  const found = await readBookmarks({ pool, relays: ["wss://r"], identity: me, signer, includePrivate: true });
  assert.deepEqual([...found.ids], [hex(1)]);
  assert.deepEqual([...found.privateIds], [hex(20)], "hex(1) is public, so it is not also private");
  assert.deepEqual([...found.privateRefs], [article]);
  assert.equal(found.unreadable, 1);
  assert.equal(found.lists, 2);
});

test("newBookmarks adds only what is missing and respects what the person removed here", () => {
  const found = {
    ids: new Set([hex(1), hex(2), hex(3)]),
    refs: new Set([article]),
    privateIds: new Set([hex(4), hex(5)]),
    privateRefs: new Set(),
  };
  const fresh = newBookmarks(found, { ids: new Set([hex(1), hex(5)]), refs: new Set(), dismissed: new Set([hex(3)]) });
  assert.deepEqual(fresh.ids, [hex(2)]);
  assert.deepEqual(fresh.refs, [article]);
  assert.deepEqual(fresh.privateIds, [hex(4)]);
});
