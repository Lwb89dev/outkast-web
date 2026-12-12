import { invoiceFixture } from "./fixtures/invoice.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateSecretKey,
  getPublicKey,
  getEventHash,
  finalizeEvent,
  nip44,
  nip59,
  nip19,
} from "nostr-tools";
import {
  validateRumor,
  publicKey,
  createMessaging,
} from "../src/services/messaging.js";
import { parseNwc } from "../src/services/nwc.js";

const alice = generateSecretKey(),
  bob = generateSecretKey();
const a = getPublicKey(alice),
  b = getPublicKey(bob);
function rumor() {
  const r = {
    kind: 14,
    created_at: 100,
    pubkey: a,
    tags: [["p", b]],
    content: "ciao",
  };
  r.id = getEventHash(r);
  return r;
}
function sealFor(r) {
  return finalizeEvent(
    { kind: 13, created_at: 99, tags: [], content: JSON.stringify(r) },
    alice,
  );
}
test("recipient validates a complete gift wrapped message", () => {
  const r = rumor();
  const seal = nip59.createSeal(r, alice, b);
  const wrap = nip59.createWrap(seal, b);
  const outer = JSON.parse(
    nip44.decrypt(wrap.content, nip44.getConversationKey(bob, wrap.pubkey)),
  );
  const inner = JSON.parse(
    nip44.decrypt(outer.content, nip44.getConversationKey(bob, outer.pubkey)),
  );
  assert.equal(validateRumor(outer, inner, b).content, "ciao");
});
test("rejects sender impersonation and messages for another recipient", () => {
  const r = rumor();
  r.pubkey = b;
  r.id = getEventHash(r);
  assert.throws(() => validateRumor(sealFor(r), r, b));
  assert.throws(() =>
    validateRumor(sealFor(rumor()), rumor(), getPublicKey(generateSecretKey())),
  );
});
test("rejects altered message contents", () => {
  const r = rumor();
  r.content = "altered";
  assert.throws(() => validateRumor(sealFor(r), r, b));
});
test("parses public identity without accepting secret keys", () => {
  assert.equal(publicKey(nip19.npubEncode(a), nip19), a);
  assert.throws(() => publicKey(nip19.nsecEncode(alice), nip19));
});
test("NWC validates connection and rejects insecure relay", () => {
  const secret = "01".repeat(32);
  assert.equal(
    parseNwc(
      `nostr+walletconnect://${a}?relay=wss://example.org&secret=${secret}`,
    ).wallet,
    a,
  );
  assert.throws(() =>
    parseNwc(
      `nostr+walletconnect://${a}?relay=ws://example.org&secret=${secret}`,
    ),
  );
});
test("logout discards a decryption completed by the old session", async () => {
  let deliver,
    identity = b,
    release;
  const wait = new Promise((resolve) => (release = resolve));
  const r = rumor(),
    seal = sealFor(r);
  const signer = {
    nip44: {
      async decrypt(key) {
        if (key === a) return JSON.stringify(r);
        await wait;
        return JSON.stringify(seal);
      },
    },
  };
  const pool = {
    querySync: async () => [
      { created_at: 1, tags: [["relay", "wss://example.org"]] },
    ],
    subscribeMany(urls, filter, handlers) {
      deliver = handlers.onevent;
      return { close() {} };
    },
  };
  const client = createMessaging({
    pool,
    getRelays: () => [],
    getIdentity: () => identity,
    getSigner: () => signer,
    onChange() {},
  });
  await client.start();
  const receiving = deliver({ id: "wrap", pubkey: b, content: "wrapped" });
  client.stop();
  identity = null;
  release();
  await receiving;
  assert.equal(client.messages.size, 0);
});

test("NWC correlates and decrypts wallet confirmation without spending funds", async () => {
  const { createNwc } = await import("../src/services/nwc.js");
  const wallet = generateSecretKey(),
    walletPub = getPublicKey(wallet),
    secret = "02".repeat(32);
  let callback;
  const pool = {
    querySync: async () => [
      {
        created_at: 1,
        content: "pay_invoice",
        tags: [["encryption", "nip44_v2"]],
      },
    ],
    subscribeMany(urls, filter, handlers) {
      callback = handlers.onevent;
      return { close() {} };
    },
    publish(urls, event) {
      const conversation = nip44.getConversationKey(wallet, event.pubkey);
      assert.equal(
        JSON.parse(nip44.decrypt(event.content, conversation)).method,
        "pay_invoice",
      );
      queueMicrotask(() =>
        callback({
          content: nip44.encrypt(
            JSON.stringify({
              result_type: "pay_invoice",
              result: { preimage: "ab".repeat(32) },
            }),
            conversation,
          ),
        }),
      );
      return [Promise.resolve("ok")];
    },
  };
  const client = createNwc(pool);
  client.connect(
    `nostr+walletconnect://${walletPub}?relay=wss://example.org&secret=${secret}`,
  );
  assert.equal((await client.pay(invoiceFixture())).preimage, "ab".repeat(32));
  client.disconnect();
  assert.equal(client.connected, false);
});

test("note links escape HTML and defer validated images to the lazy media loader", async () => {
  const { renderText } = await import("../src/lib/content.js");
  const output = renderText(
    "<script>alert(1)</script> https://example.org/a.png",
  );
  assert.ok(!output.includes("<script>"));
  assert.ok(output.includes("&lt;script&gt;"));
  assert.ok(output.includes('<img class="note-media"'));
  assert.ok(output.includes('data-avatar-src="https://example.org/a.png"'));
  assert.ok(!/\ssrc=/.test(output));
  assert.ok(output.includes('loading="lazy"'));
  assert.ok(output.includes('referrerpolicy="no-referrer"'));
});

test("public list merge preserves private ciphertext and unknown tags", async () => {
  const { mergePublicList } = await import("../src/lib/lists.js");
  const original = {
    tags: [
      ["a", "article"],
      ["e", "note", "relay"],
    ],
    content: "encrypted",
  };
  const merged = mergePublicList(original, "e", ["note", "next"]);
  assert.equal(merged.content, "encrypted");
  assert.equal(merged.tags.length, 3);
  assert.deepEqual(merged.tags[1], ["e", "note", "relay"]);
  assert.equal(original.tags.length, 2);
});

test("routes reject invalid identities and accept shareable threads", async () => {
  const { parseRoute, routeHash } = await import("../src/lib/routes.js");
  assert.deepEqual(parseRoute("#/profile/invalid"), { page: "global" });
  assert.deepEqual(parseRoute(routeHash("thread", a)), {
    page: "thread",
    id: a,
  });
});
