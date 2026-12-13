import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  loadSession,
  saveSession,
  clearSession,
  parseSession,
  loadAccounts,
  activateAccount,
  forgetAccount,
  suspendSession,
  ACCOUNTS_KEY,
  MAX_ACCOUNTS,
  SESSION_KEY,
} from "../src/services/session-store.js";

const hex = (c) => c.repeat(64);
const memory = () => {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    data,
  };
};
let store;
beforeEach(() => {
  store = memory();
  Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true });
});

test("an extension session is remembered by public key only", () => {
  assert.equal(saveSession({ kind: "nip07", identity: hex("a") }), true);
  assert.deepEqual(loadSession(), { v: 1, kind: "nip07", identity: hex("a") });
  assert.doesNotMatch(store.getItem(SESSION_KEY), /secret|nsec/);
  clearSession();
  assert.equal(loadSession(), null);
});

test("a remote signer session keeps the client key and bunker, never a one-time secret", () => {
  saveSession({
    kind: "nip46",
    identity: hex("a"),
    clientKey: hex("c"),
    secret: "one-time",
    bunker: { pubkey: hex("b"), relays: ["wss://relay.example.org/", "wss://relay.example.org/"], secret: "one-time" },
  });
  const saved = loadSession();
  assert.equal(saved.kind, "nip46");
  assert.equal(saved.clientKey, hex("c"));
  assert.deepEqual(saved.bunker.relays, ["wss://relay.example.org/"]);
  assert.doesNotMatch(store.getItem(SESSION_KEY), /one-time/);
});

test("malformed, tampered or unsafe records are discarded instead of being trusted", () => {
  const bad = [
    "not json",
    JSON.stringify({ v: 2, kind: "nip07", identity: hex("a") }),
    JSON.stringify({ v: 1, kind: "nip07", identity: "npub1xyz" }),
    JSON.stringify({ v: 1, kind: "other", identity: hex("a") }),
    JSON.stringify({ v: 1, kind: "nip46", identity: hex("a"), clientKey: "zz", bunker: { pubkey: hex("b"), relays: ["wss://relay.example.org"] } }),
    JSON.stringify({ v: 1, kind: "nip46", identity: hex("a"), clientKey: hex("c"), bunker: { pubkey: hex("b"), relays: ["ws://relay.example.org"] } }),
    JSON.stringify({ v: 1, kind: "nip46", identity: hex("a"), clientKey: hex("c"), bunker: { pubkey: hex("b"), relays: [] } }),
  ];
  for (const raw of bad) {
    assert.equal(parseSession(raw), null, raw);
    store.setItem(SESSION_KEY, raw);
    assert.equal(loadSession(), null);
    assert.equal(store.getItem(SESSION_KEY), null, "an unusable record is removed");
  }
  assert.throws(() => saveSession({ kind: "nip07", identity: "nope" }));
});

test("storage that refuses writes does not break sign-in", () => {
  Object.defineProperty(globalThis, "localStorage", {
    value: { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => {} },
    configurable: true,
  });
  assert.equal(saveSession({ kind: "nip07", identity: hex("a") }), false);
});

const remote = (id, client) => ({
  kind: "nip46",
  identity: hex(id),
  clientKey: hex(client),
  bunker: { pubkey: hex("b"), relays: [`wss://relay-${id}.example.org/`] },
});

test("several accounts stay remembered, in the order they were added, and the last one saved is the active one", () => {
  saveSession({ kind: "nip07", identity: hex("a") });
  saveSession(remote("1", "c"));
  saveSession(remote("2", "d"));
  assert.deepEqual(loadAccounts().map((a) => a.identity), [hex("a"), hex("1"), hex("2")]);
  assert.equal(loadSession().identity, hex("2"));
  // Saving again updates the account in place instead of duplicating it or changing its position.
  saveSession({ kind: "nip07", identity: hex("1") });
  assert.deepEqual(loadAccounts().map((a) => [a.identity, a.kind]), [[hex("a"), "nip07"], [hex("1"), "nip07"], [hex("2"), "nip46"]]);
  assert.equal(loadSession().identity, hex("1"));
});

test("each remote account keeps its own client key and no account's key leaks into another", () => {
  saveSession(remote("1", "c"));
  saveSession(remote("2", "d"));
  const [first, second] = loadAccounts();
  assert.equal(first.clientKey, hex("c"));
  assert.equal(second.clientKey, hex("d"));
  assert.equal(activateAccount(hex("1")).clientKey, hex("c"));
  assert.equal(loadSession().clientKey, hex("c"));
  assert.doesNotMatch(store.getItem(ACCOUNTS_KEY), /secret|nsec/);
});

test("switching only changes which account is active; an unknown account cannot be activated", () => {
  saveSession({ kind: "nip07", identity: hex("a") });
  saveSession(remote("1", "c"));
  assert.deepEqual(activateAccount(hex("a")), { v: 1, kind: "nip07", identity: hex("a") });
  assert.equal(loadSession().identity, hex("a"));
  assert.equal(loadAccounts().length, 2);
  assert.equal(activateAccount(hex("f")), null);
  assert.equal(loadSession().identity, hex("a"), "the active account is untouched");
});

test("signing out forgets only the active account; the others stay signed in", () => {
  saveSession({ kind: "nip07", identity: hex("a") });
  saveSession(remote("1", "c"));
  clearSession();
  assert.equal(loadSession(), null);
  assert.deepEqual(loadAccounts().map((a) => a.identity), [hex("a")]);
  activateAccount(hex("a"));
  forgetAccount(hex("a"));
  assert.deepEqual(loadAccounts(), []);
  assert.equal(loadSession(), null);
});

test("forgetting an account that is not active leaves the active one in place", () => {
  saveSession({ kind: "nip07", identity: hex("a") });
  saveSession(remote("1", "c"));
  forgetAccount(hex("a"));
  assert.deepEqual(loadAccounts().map((a) => a.identity), [hex("1")]);
  assert.equal(loadSession().identity, hex("1"));
});

test("a browser that only ever had the single-session record still lists that account", () => {
  store.setItem(SESSION_KEY, JSON.stringify({ v: 1, kind: "nip07", identity: hex("a") }));
  assert.deepEqual(loadAccounts().map((a) => a.identity), [hex("a")]);
  saveSession(remote("1", "c"));
  assert.deepEqual(loadAccounts().map((a) => a.identity), [hex("a"), hex("1")]);
});

test("a damaged list is ignored entry by entry, and cannot hide the active account", () => {
  store.setItem(ACCOUNTS_KEY, JSON.stringify([{ v: 1, kind: "nip07", identity: "nope" }, { v: 1, kind: "nip07", identity: hex("a") }, { v: 1, kind: "nip07", identity: hex("a") }, 7, null]));
  assert.deepEqual(loadAccounts().map((a) => a.identity), [hex("a")]);
  store.setItem(ACCOUNTS_KEY, "not json");
  saveSession({ kind: "nip07", identity: hex("b") });
  assert.deepEqual(loadAccounts().map((a) => a.identity), [hex("b")]);
});

test("past the bound the oldest account that is not the one being saved makes room", () => {
  for (let i = 0; i < MAX_ACCOUNTS; i++) saveSession({ kind: "nip07", identity: i.toString(16).padStart(64, "0") });
  assert.equal(loadAccounts().length, MAX_ACCOUNTS);
  saveSession({ kind: "nip07", identity: hex("f") });
  const ids = loadAccounts().map((a) => a.identity);
  assert.equal(ids.length, MAX_ACCOUNTS);
  assert.equal(ids.includes("0".repeat(64)), false, "the oldest was dropped");
  assert.equal(ids.at(-1), hex("f"));
  assert.equal(loadSession().identity, hex("f"));
});

test("suspending the session keeps every account remembered, including the one that was active", () => {
  saveSession({ kind: "nip07", identity: hex("a") });
  saveSession(remote("1", "c"));
  suspendSession();
  assert.equal(loadSession(), null);
  assert.deepEqual(loadAccounts().map((a) => a.identity), [hex("a"), hex("1")]);
  // An install that only had the single-session record keeps that account too.
  store.data.clear();
  store.setItem(SESSION_KEY, JSON.stringify({ v: 1, kind: "nip07", identity: hex("a") }));
  suspendSession();
  assert.equal(loadSession(), null);
  assert.deepEqual(loadAccounts().map((a) => a.identity), [hex("a")]);
});
