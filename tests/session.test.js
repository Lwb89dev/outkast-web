import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  loadSession,
  saveSession,
  clearSession,
  parseSession,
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
