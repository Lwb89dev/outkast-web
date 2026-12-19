import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateSecretKey,
  getPublicKey,
  finalizeEvent,
  nip44,
  nip59,
  getEventHash,
} from "nostr-tools";
import { createMessaging } from "../src/services/messaging.js";
import { createZapValidator } from "../src/services/zap-receipts.js";
import { invoiceFixture, preimage } from "./fixtures/invoice.js";
import { sha256Hex } from "../src/services/invoices.js";
const a = generateSecretKey(),
  b = generateSecretKey(),
  providerKey = generateSecretKey(),
  alice = getPublicKey(a),
  bob = getPublicKey(b),
  provider = getPublicKey(providerKey);
const sign = (e, key = a) => finalizeEvent(e, key);
const signer = (key) => ({
  signEvent: async (e) => sign(e, key),
  nip44: {
    encrypt: async (p, s) => nip44.encrypt(s, nip44.getConversationKey(key, p)),
    decrypt: async (p, s) => nip44.decrypt(s, nip44.getConversationKey(key, p)),
  },
});
test("message retry reuses exact gift wraps, does not re-sign and skips accepted destinations", async () => {
  let failed = true,
    signatures = 0;
  const sent = [],
    s = signer(a);
  const pool = {
    querySync: async (urls, filter) => [
      {
        created_at: 100,
        tags: [
          [
            "relay",
            filter.authors[0] === alice
              ? "wss://alice.example/"
              : "wss://bob.example/",
          ],
        ],
      },
    ],
    publish(urls, event) {
      sent.push({ url: urls[0], id: event.id });
      return [
        urls[0].includes("bob") && failed
          ? Promise.reject(new Error("offline"))
          : Promise.resolve("ok"),
      ];
    },
  };
  const client = createMessaging({
    pool,
    getIdentity: () => alice,
    getRelays: () => [],
    getSigner: () => ({
      ...s,
      signEvent: async (e) => {
        signatures++;
        return s.signEvent(e);
      },
    }),
    onChange() {},
  });
  await assert.rejects(client.send(bob, "hello"), /Nessun relay/);
  const job = [...client.outbox.values()][0];
  assert.equal(job.status, "failed");
  failed = false;
  await client.retry(job.id);
  assert.equal(signatures, 2);
  assert.equal(sent.filter((e) => e.url.includes("alice")).length, 1);
  const receiver = sent.filter((e) => e.url.includes("bob"));
  assert.equal(receiver[0].id, receiver[1].id);
  assert.equal(client.conversations()[0].peer, bob);
  client.stop();
});
test("message history separates conversations and tracks unread counts", async () => {
  const third = generateSecretKey(),
    thirdPub = getPublicKey(third),
    data = [];
  for (let i = 0; i < 5; i++)
    data.push(
      nip59.wrapEvent(
        {
          kind: 14,
          created_at: 100 + i,
          tags: [["p", bob]],
          content: "hello " + i,
        },
        a,
        bob,
      ),
    );
  data.push(
    nip59.wrapEvent(
      { kind: 14, created_at: 110, tags: [["p", bob]], content: "other" },
      third,
      bob,
    ),
  );
  let handlers;
  const pool = {
    querySync: async (urls, f) =>
      f.kinds[0] === 10050
        ? [{ created_at: 1, tags: [["relay", "wss://inbox.example/"]] }]
        : data
            .filter((e) => f.until === undefined || e.created_at <= f.until)
            .sort((a, b) => b.created_at - a.created_at)
            .slice(0, f.limit),
    subscribeMany(urls, f, h) {
      handlers = h;
      return { close() {} };
    },
  };
  const client = createMessaging({
    pool,
    getIdentity: () => bob,
    getRelays: () => [],
    getSigner: () => signer(b),
    onChange() {},
  });
  await client.start();
  await handlers.onevent(data[0]);
  await client.more();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(client.messages.size, 6);
  assert.equal(client.conversations().length, 2);
  assert.equal(client.conversations().find((c) => c.peer === alice).unread, 5);
  client.markRead(alice);
  assert.equal(client.conversations().find((c) => c.peer === alice).unread, 0);
  assert.equal(
    client.conversations().find((c) => c.peer === thirdPub).unread,
    1,
  );
  client.markAllRead();
  assert.ok(client.conversations().every((c) => c.unread === 0));
  const incoming = nip59.wrapEvent(
    { kind: 14, created_at: 120, tags: [["p", bob]], content: "new after mark all" },
    third, bob,
  );
  await handlers.onevent(incoming);
  assert.equal(client.conversations().find((c) => c.peer === thirdPub).unread, 1);
  client.stop();
  assert.equal(client.messages.size, 0);
});
test("an initial burst from multiple inbox relays does not discard messages beyond the first hundred", async () => {
  let deliver;
  const client = createMessaging({
    pool: {
      querySync: async () => [{ created_at: 1, tags: [["relay", "wss://inbox.example/"]] }],
      subscribeMany(urls, filter, handlers) { deliver = handlers.onevent; return { close() {} }; },
    },
    getIdentity: () => bob, getRelays: () => [], getSigner: () => signer(b), onChange() {},
  });
  await client.start();
  const burst = Array.from({ length: 120 }, (_, i) => nip59.wrapEvent({
    kind: 14, created_at: 100 + i, tags: [["p", bob]], content: "burst " + i,
  }, a, bob));
  await Promise.all(burst.map(deliver));
  assert.equal(client.messages.size, 120);
  assert.equal(client.failed.size, 0);
  client.stop();
});

test("reconnecting retries failed decryptions and leaves already decrypted messages alone", async () => {
  let deliver, rejectDecrypt = true, decrypts = 0;
  const normal = signer(b);
  const client = createMessaging({
    pool: {
      querySync: async () => [{ created_at: 1, tags: [["relay", "wss://inbox.example/"]] }],
      subscribeMany(urls, filter, handlers) { deliver = handlers.onevent; return { close() {} }; },
    },
    getIdentity: () => bob, getRelays: () => [], onChange() {},
    getSigner: () => ({ nip44: { async decrypt(...args) {
      decrypts++;
      if (rejectDecrypt) throw new Error("Permission denied");
      return normal.nip44.decrypt(...args);
    } } }),
  });
  const event = nip59.wrapEvent({ kind: 14, created_at: 100, tags: [["p", bob]], content: "retry me" }, a, bob);
  await client.start();
  await deliver(event);
  assert.equal(client.failed.size, 1);
  assert.equal(client.messages.size, 0);
  rejectDecrypt = false;
  await client.start();
  assert.equal(client.failed.size, 0);
  assert.equal(client.messages.size, 1);
  const completed = decrypts;
  await client.start();
  await deliver(event);
  assert.equal(decrypts, completed);
  client.stop();
});
async function receipt({
  amount = "21000",
  requestAmount = "21000",
  key = providerKey,
  badHash = false,
} = {}) {
  const target = sign(
    { kind: 1, created_at: 100, tags: [], content: "post" },
    b,
  );
  const request = sign({
    kind: 9734,
    created_at: 100,
    tags: [
      ["p", bob],
      ["e", target.id],
      ["amount", requestAmount],
      ["relays", "wss://example.org"],
    ],
    content: "zap",
  });
  const description = JSON.stringify(request),
    hash = await sha256Hex(new TextEncoder().encode(description));
  const invoice = invoiceFixture({
    amount: Number(amount),
    descriptionHash: badHash ? "ab".repeat(32) : hash,
    now: 100,
    expiry: 3600,
  });
  const event = sign(
    {
      kind: 9735,
      created_at: 101,
      tags: [
        ["p", bob],
        ["e", target.id],
        ["bolt11", invoice],
        ["description", description],
        ["preimage", preimage],
      ],
      content: "",
    },
    key,
  );
  return { target, event };
}
test("zap receipts authenticate provider, target, amount and description even for historical invoices", async () => {
  const { target, event } = await receipt();
  const validator = createZapValidator({
    getProfile: async () => ({ lud16: "bob@example.org" }),
    getTarget: async () => target,
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({ allowsNostr: true, nostrPubkey: provider }),
    }),
  });
  const accepted = await validator.validate(event);
  assert.equal(accepted.millisats, "21000");
  const duplicate = sign({ ...event, created_at: 102 }, providerKey);
  await validator.validate(duplicate);
  assert.equal(validator.total({ eventId: target.id }).count, 1);
  assert.equal(validator.total({ recipient: bob }).millisats, "21000");
  const wrongProvider = await receipt({ key: a });
  assert.equal(await validator.validate(wrongProvider.event), null);
  const wrongAmount = await receipt({ requestAmount: "22000" });
  assert.equal(await validator.validate(wrongAmount.event), null);
  const wrongHash = await receipt({ badHash: true });
  assert.equal(await validator.validate(wrongHash.event), null);
  assert.equal(validator.total({ eventId: target.id }).count, 1);
});

test("zap receipts are listed offline as unverified claims, and transient provider failures are retried", async () => {
  const { target, event } = await receipt();
  let up = false;
  const retries = [];
  const validator = createZapValidator({
    getProfile: async () => ({ lud16: "bob@example.org" }),
    getTarget: async () => target,
    fetchImpl: async () => {
      if (!up) throw new Error("rete assente");
      return { ok: true, json: async () => ({ allowsNostr: true, nostrPubkey: provider }) };
    },
    retryLater: (r, delay) => retries.push([r.id, delay]),
  });
  // Offline: a claim that names sender and amount but is not counted in totals.
  const claim = await validator.inspect(event);
  assert.equal(claim.verified, false);
  assert.equal(claim.millisats, "21000");
  assert.equal(validator.get(event.id).verified, false);
  assert.equal(validator.total({ eventId: target.id }).count, 0);
  // A receipt that does not even hold together offline never becomes a claim.
  const wrongHash = await receipt({ badHash: true });
  assert.equal(await validator.inspect(wrongHash.event), null);
  assert.equal(validator.get(wrongHash.event.id), null);
  // Provider unreachable: not verified yet, but scheduled again rather than cached as a final error.
  assert.equal(await validator.validate(event), null);
  assert.equal(retries.length, 1);
  assert.equal(retries[0][0], event.id);
  up = true;
  assert.equal(await validator.validate(event), null, "too early: waits for the scheduled retry");
  const verified = await validator.retry(event);
  assert.equal(verified.verified, true);
  assert.equal(validator.get(event.id).verified, true);
  assert.equal(validator.total({ eventId: target.id }).count, 1);
  // A forged provider signature is final: no retry is scheduled.
  const forged = await receipt({ key: a });
  assert.equal(await validator.validate(forged.event), null);
  assert.equal(retries.length, 1);
});
