import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generateSecretKey,
  getPublicKey,
  finalizeEvent,
  nip19,
} from "nostr-tools";
import { createHash } from "node:crypto";
import { uploadMedia, uploadTypeOf, MAX_UPLOAD_BYTES, MAX_AUDIO_UPLOAD_BYTES } from "../src/services/blossom.js";
import { readDraft, buildNote } from "../src/services/drafts.js";
import {
  parseRelayList,
  createRelayDirectory,
} from "../src/services/relay-directory.js";
import { requestZap } from "../src/services/zaps.js";
import { inspectInvoice } from "../src/services/invoices.js";
import { invoiceFixture } from "./fixtures/invoice.js";
const key = generateSecretKey(),
  identity = getPublicKey(key),
  other = getPublicKey(generateSecretKey());
const signEvent = async (event) => finalizeEvent(event, key);

test("Blossom authorizes exactly the hash and server and checks the response", async () => {
  const file = new Blob(["test bytes"], { type: "image/png" });
  let called = false;
  const result = await uploadMedia({
    file,
    server: "https://media.example/",
    identity,
    signEvent,
    isCurrent: () => true,
    fetchImpl: async (url, options) => {
      called = true;
      const auth = JSON.parse(
        Buffer.from(
          options.headers.Authorization.slice(6),
          "base64url",
        ).toString(),
      );
      assert.equal(auth.kind, 24242);
      assert.ok(
        auth.tags.some((t) => t[0] === "server" && t[1] === "media.example"),
      );
      const hash = createHash("sha256")
        .update(Buffer.from(await file.arrayBuffer()))
        .digest("hex");
      assert.ok(auth.tags.some((t) => t[0] === "x" && t[1] === hash));
      assert.equal(options.body, file);
      assert.equal(options.credentials, "omit");
      return {
        ok: true,
        json: async () => ({
          sha256: hash,
          size: file.size,
          url: "https://media.example/" + hash + ".png",
        }),
      };
    },
  });
  assert.ok(called);
  assert.equal(result.type, "image/png");
});
test("Blossom does not upload after account change or with unsupported files", async () => {
  let calls = 0;
  const input = {
    file: new Blob(["test"], { type: "image/png" }),
    server: "https://media.example/",
    identity,
    signEvent,
    isCurrent: () => false,
    fetchImpl: async () => {
      calls++;
    },
  };
  await assert.rejects(uploadMedia(input), /Sessione cambiata/);
  await assert.rejects(
    uploadMedia({ ...input, file: { size: MAX_UPLOAD_BYTES + 1 } }),
    /25 MB/,
  );
  await assert.rejects(
    uploadMedia({
      ...input,
      file: new Blob(["<svg>"], { type: "image/svg+xml" }),
    }),
    /Formato/,
  );
  assert.equal(calls, 0);
});
test("Blossom accepts audio in any format below 50 MB, recognised by type or by extension", async () => {
  const named = (name, type, size = 10) => ({ name, type, size });
  assert.equal(uploadTypeOf(named("a.flac", "")), "audio/flac");
  assert.equal(uploadTypeOf(named("a.opus", "application/octet-stream")), "audio/ogg");
  assert.equal(uploadTypeOf(named("a.wma", "audio/x-ms-wma")), "audio/x-ms-wma");
  assert.equal(uploadTypeOf(named("a.m4a", "audio/x-m4a")), "audio/mp4");
  assert.equal(uploadTypeOf(named("a.exe", "application/octet-stream")), "");
  assert.equal(uploadTypeOf(named("a.svg", "image/svg+xml")), "");
  let calls = 0;
  const input = { server: "https://media.example/", identity, signEvent, isCurrent: () => true, fetchImpl: async () => { calls++; } };
  await assert.rejects(uploadMedia({ ...input, file: named("big.flac", "", MAX_AUDIO_UPLOAD_BYTES) }), /50 MB/);
  await assert.rejects(uploadMedia({ ...input, file: named("big.mp4", "video/mp4", MAX_UPLOAD_BYTES + 1) }), /25 MB/);
  assert.equal(calls, 0);

  // 30 MB of audio is allowed and goes up with the type taken from its extension.
  const file = new File([new Uint8Array(30 * 1024 * 1024)], "live.flac", { type: "" });
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer())), (n) => n.toString(16).padStart(2, "0")).join("");
  let sentType = "";
  const result = await uploadMedia({
    ...input,
    file,
    fetchImpl: async (_url, init) => {
      sentType = init.headers["Content-Type"];
      return new Response(JSON.stringify({ url: "https://media.example/" + hash + ".flac", sha256: hash, size: file.size }), { headers: { "content-type": "application/json" } });
    },
  });
  assert.equal(sentType, "audio/flac");
  assert.equal(result.type, "audio/flac");
});
test("drafts stay scoped to an identity and notes retain reply, quote and hashtag tags", () => {
  const parent = { id: "ab".repeat(32), pubkey: other, tags: [] };
  const storage = new Map();
  storage.getItem = storage.get.bind(storage);
  storage.set(
    "outkast-draft:" + identity,
    JSON.stringify({
      text:
        "hello #Nostr nostr:" +
        nip19.neventEncode({ id: parent.id, author: other }),
      reply: parent,
      attachments: [],
    }),
  );
  const draft = readDraft(storage, identity),
    event = buildNote(draft, identity);
  assert.equal(readDraft(storage, other).text, "");
  assert.ok(event.tags.some((t) => t[0] === "e" && t[3] === "root"));
  assert.ok(event.tags.some((t) => t[0] === "q" && t[1] === parent.id));
  assert.ok(event.tags.some((t) => t[0] === "t" && t[1] === "nostr"));
  const rootNoteId = "11".repeat(32);
  const legacyComment = { id: "22".repeat(32), pubkey: other, tags: [["e", rootNoteId]] };
  const replyToLegacy = buildNote({ ...draft, text: "risposta al commento", reply: legacyComment }, identity);
  assert.ok(replyToLegacy.tags.some((t) => t[0] === "e" && t[1] === rootNoteId && t[3] === "root"));
  assert.ok(replyToLegacy.tags.some((t) => t[0] === "e" && t[1] === legacyComment.id && t[3] === "reply"));
});
test("NIP-65 routes publications to author outbox and tagged recipient inbox", async () => {
  const eventA = {
    pubkey: identity,
    created_at: 10,
    tags: [
      ["r", "wss://out.example", "write"],
      ["r", "wss://read.example", "read"],
    ],
  };
  const eventB = {
    pubkey: other,
    created_at: 10,
    tags: [
      ["r", "wss://other.example", "read"],
      ["r", "ws://insecure.example"],
    ],
  };
  assert.deepEqual(parseRelayList(eventA).write, ["wss://out.example/"]);
  const directory = createRelayDirectory({
    pool: { querySync: async () => [eventA, eventB] },
    getRelays: () => ["wss://fallback.example"],
  });
  const urls = await directory.destinations({
    pubkey: identity,
    tags: [["p", other]],
  });
  assert.deepEqual(urls.sort(), ["wss://other.example/", "wss://out.example/"]);
  const requests = await directory.followingRequests([identity]);
  assert.equal(requests[0].url, "wss://out.example/");
});
test("invoices reject expired or mismatched amounts and descriptions", () => {
  const invoice = invoiceFixture({ descriptionHash: "ab".repeat(32) });
  assert.equal(inspectInvoice(invoice).millisats, "21000");
  assert.throws(() => inspectInvoice(invoice, { amount: 1000 }), /importo/);
  assert.throws(
    () => inspectInvoice(invoice, { descriptionHash: "cd".repeat(32) }),
    /richiesta/,
  );
  assert.throws(() => inspectInvoice(invoiceFixture({ now: 100 })), /scaduta/);
});
test("zap request binds the invoice to the signed request and never publishes to relays", async () => {
  let calls = 0;
  const prepared = await requestZap({
    profile: { lud16: "alice@example.org" },
    recipient: other,
    note: { id: "ab".repeat(32), kind: 1, tags: [] },
    sats: 21,
    relays: ["wss://example.org"],
    identity,
    signEvent,
    isCurrent: () => true,
    fetchImpl: async (url) => {
      calls++;
      if (calls === 1)
        return {
          ok: true,
          json: async () => ({
            tag: "payRequest",
            allowsNostr: true,
            nostrPubkey: other,
            minSendable: 1000,
            maxSendable: 100000,
            callback: "https://example.org/invoice",
          }),
        };
      const request = new URL(url).searchParams.get("nostr");
      const parsed = JSON.parse(request);
      assert.equal(parsed.kind, 9734);
      assert.ok(parsed.tags.some((t) => t[0] === "e"));
      const descriptionHash = createHash("sha256")
        .update(request)
        .digest("hex");
      return {
        ok: true,
        json: async () => ({ pr: invoiceFixture({ descriptionHash }) }),
      };
    },
  });
  assert.equal(prepared.millisats, "21000");
  assert.equal(calls, 2);
});

test("interaction counts deduplicate authors and distinguish direct replies from ancestors", async () => {
  const { summarizeInteractions } =
    await import("../src/services/note-stats.js");
  const id = "note";
  const events = [
    { kind: 7, pubkey: identity, tags: [["e", id]], content: "+" },
    { kind: 7, pubkey: identity, tags: [["e", id]], content: "❤️" },
    { kind: 7, pubkey: other, tags: [["e", id]], content: "-" },
    { kind: 1, id: "reply", tags: [["e", id]], pubkey: other },
    {
      kind: 1,
      id: "nested",
      tags: [
        ["e", id],
        ["e", "reply"],
      ],
      pubkey: other,
    },
  ];
  assert.deepEqual(summarizeInteractions(events, id), {
    reactions: 1,
    reposts: 0,
    replies: 1,
  });
});

test("quoted note and profile references become internal links", async () => {
  const { renderText } = await import("../src/lib/content.js");
  const id = "ab".repeat(32);
  assert.ok(
    renderText("nostr:" + nip19.neventEncode({ id })).includes(
      "#/thread/" + id,
    ),
  );
  assert.ok(
    renderText("nostr:" + nip19.npubEncode(identity)).includes(
      "#/profile/" + identity,
    ),
  );
});

test("offline worker handles only shell files and navigation, not private or external requests", async () => {
  const { readFileSync } = await import("node:fs");
  const { runInNewContext } = await import("node:vm");
  const handlers = new Map();
  const worker = readFileSync("dist/sw.js", "utf8");
  let matches = 0;
  runInNewContext(worker, {
    URL,
    self: {
      location: { origin: "https://outkast.example" },
      addEventListener: (name, fn) => handlers.set(name, fn),
    },
    caches: {
      open: async () => ({
        match: async () => {
          matches++;
          return "shell";
        },
      }),
    },
    fetch: async () => {
      throw new Error("offline");
    },
  });
  const fetchHandler = handlers.get("fetch");
  let intercepted = false;
  const event = (request) => ({
    request,
    respondWith() {
      intercepted = true;
    },
  });
  fetchHandler(
    event({ method: "POST", url: "https://outkast.example/upload" }),
  );
  fetchHandler(event({ method: "GET", url: "https://wallet.example/invoice" }));
  fetchHandler(
    event({ method: "GET", url: "https://outkast.example/api/messages" }),
  );
  assert.equal(intercepted, false);
  let result;
  fetchHandler({
    request: {
      method: "GET",
      mode: "navigate",
      url: "https://outkast.example/",
    },
    respondWith(p) {
      result = p;
    },
  });
  assert.equal(await result, "shell");
  assert.equal(matches, 1);
  assert.ok(readFileSync("dist/logo.png").length > 0);
});
