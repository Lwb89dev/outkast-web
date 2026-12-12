import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateSecretKey,
  getPublicKey,
  finalizeEvent,
  nip44,
  matchFilter,
} from "nostr-tools";
import { createRemoteSession } from "../src/services/remote-signer.js";
import { guardSigner } from "../src/services/signer.js";
const tick = () => new Promise((r) => setTimeout(r, 10));
function transport() {
  const bunkerKey = generateSecretKey(),
    userKey = generateSecretKey(),
    bunker = getPublicKey(bunkerKey),
    identity = getPublicKey(userKey),
    subs = [];
  let requests = [];
  let failures = 0;
  const pool = {
    subscribe(urls, filter, handlers) {
      const sub = {
        filter,
        handlers,
        closed: false,
        close() {
          this.closed = true;
          queueMicrotask(() => handlers.onclose?.());
        },
      };
      subs.push(sub);
      if (handlers.abort)
        handlers.abort.addEventListener("abort", () => sub.close());
      return sub;
    },
    publish(urls, event) {
      if (failures > 0) {
        failures--;
        return [Promise.reject(new Error("offline"))];
      }
      const conv = nip44.getConversationKey(bunkerKey, event.pubkey),
        request = JSON.parse(nip44.decrypt(event.content, conv));
      requests.push(request);
      let result =
        request.method === "get_public_key"
          ? identity
          : request.method === "switch_relays"
            ? null
            : request.method === "sign_event"
              ? JSON.stringify(
                  finalizeEvent(JSON.parse(request.params[0]), userKey),
                )
              : "ack";
      if (request.method === "switch_relays") result = JSON.stringify(null);
      queueMicrotask(() => emit({ id: request.id, result }, event.pubkey));
      return [Promise.resolve("ok")];
    },
    destroy() {
      for (const sub of subs) if (!sub.closed) sub.close();
    },
  };
  function emit(response, recipient) {
    const event = finalizeEvent(
      {
        kind: 24133,
        created_at: Math.floor(Date.now() / 1000),
        tags: [["p", recipient]],
        content: nip44.encrypt(
          JSON.stringify(response),
          nip44.getConversationKey(bunkerKey, recipient),
        ),
      },
      bunkerKey,
    );
    for (const sub of subs)
      if (!sub.closed && matchFilter(sub.filter, event))
        sub.handlers.onevent(event);
  }
  return { pool, identity, bunker, requests, emit, subs, failNext: (n = 1) => (failures = n) };
}
test("real NIP-46 RPC handshake uses returned user identity, signs exact events and closes pending channels", async () => {
  const mock = transport(),
    session = createRemoteSession({ makePool: () => mock.pool });
  const result = await session.connect(
    `bunker://${mock.bunker}?relay=wss://example.org&secret=one-time`,
  );
  assert.equal(result.identity, mock.identity);
  assert.notEqual(result.identity, mock.bunker);
  let current = true;
  const signer = guardSigner(result.signer, result.identity, () => current);
  const signed = await signer.signEvent({
    kind: 1,
    pubkey: result.identity,
    created_at: 100,
    tags: [],
    content: "intended",
  });
  assert.equal(signed.pubkey, result.identity);
  assert.equal(signed.content, "intended");
  assert.ok(mock.requests.some((r) => r.method === "connect"));
  current = false;
  await session.logout();
  assert.ok(mock.requests.some((r) => r.method === "logout"));
  assert.ok(mock.subs.every((s) => s.closed));
});
test("nostrconnect pairing ignores a spoofed secret before accepting the matching response", async () => {
  const mock = transport(),
    session = createRemoteSession({ makePool: () => mock.pool });
  const { uri, result } = session.pairing(["wss://example.org"]);
  const parsed = new URL(uri);
  let connected = false;
  result.then(() => (connected = true));
  mock.emit({ id: "spoof", result: "wrong-secret" }, parsed.hostname);
  await tick();
  assert.equal(connected, false);
  mock.emit(
    { id: "valid", result: parsed.searchParams.get("secret") },
    parsed.hostname,
  );
  const established = await result;
  assert.equal(established.identity, mock.identity);
  session.close();
});

test("a saved session resumes with the same client key, without a secret and without a new approval", async () => {
  const mock = transport();
  const first = createRemoteSession({ makePool: () => mock.pool });
  const connected = await first.connect(
    `bunker://${mock.bunker}?relay=wss://example.org&secret=one-time`,
  );
  const saved = { ...first.snapshot(), identity: connected.identity };
  assert.match(saved.clientKey, /^[a-f0-9]{64}$/);
  assert.equal(saved.bunker.pubkey, mock.bunker);
  first.close(); // what pagehide does: memory is wiped, the remembered record is what survives
  assert.equal(first.snapshot(), null);
  const before = mock.requests.length;
  const second = createRemoteSession({ makePool: () => mock.pool });
  const resumed = await second.restore({ kind: "nip46", ...saved });
  assert.equal(resumed.identity, connected.identity);
  const resumedRequests = mock.requests.slice(before);
  assert.deepEqual(resumedRequests.map((r) => r.method), ["get_public_key"], "no connect, no secret");
  const guarded = guardSigner(resumed.signer, resumed.identity, () => true);
  const signed = await guarded.signEvent({ kind: 1, pubkey: resumed.identity, created_at: 100, tags: [], content: "after reload" });
  assert.equal(signed.content, "after reload");
  second.close();
});

test("restoring announces the client again only when the signer does not recognise it", async () => {
  const mock = transport();
  const first = createRemoteSession({ makePool: () => mock.pool });
  const connected = await first.connect(`bunker://${mock.bunker}?relay=wss://example.org`);
  const saved = { kind: "nip46", ...first.snapshot(), identity: connected.identity };
  first.close();
  const before = mock.requests.length;
  mock.failNext(0);
  const second = createRemoteSession({ makePool: () => mock.pool });
  await second.restore(saved);
  assert.equal(mock.requests.slice(before).some((r) => r.method === "connect"), false);
  second.close();
});

test("a request that fails only because the channel dropped is retried once on a fresh channel", async () => {
  const mock = transport();
  const session = createRemoteSession({ makePool: () => mock.pool });
  const result = await session.connect(`bunker://${mock.bunker}?relay=wss://example.org`);
  const guarded = guardSigner(result.signer, result.identity, () => true);
  mock.failNext(1);
  const signed = await guarded.signEvent({ kind: 1, pubkey: result.identity, created_at: 100, tags: [], content: "survives a dropped relay" });
  assert.equal(signed.content, "survives a dropped relay");
  // A second consecutive failure is reported, not retried forever.
  mock.failNext(2);
  await assert.rejects(guarded.signEvent({ kind: 1, pubkey: result.identity, created_at: 101, tags: [], content: "x" }));
  session.close();
});

test("restore refuses a record with unsafe relays", async () => {
  const mock = transport();
  const session = createRemoteSession({ makePool: () => mock.pool });
  await assert.rejects(
    session.restore({ clientKey: "c".repeat(64), bunker: { pubkey: mock.bunker, relays: ["ws://127.0.0.1:7777"] } }),
    /non valida/,
  );
});
