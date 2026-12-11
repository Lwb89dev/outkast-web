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
  return { pool, identity, bunker, requests, emit, subs };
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
