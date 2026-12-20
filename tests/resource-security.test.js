import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSecretKey, finalizeEvent } from "nostr-tools";
import {
  verifyNostrEvent,
  MAX_EVENT_CHARS,
} from "../src/lib/event-verification.js";
import { publicNetworkUrl } from "../src/lib/safe-url.js";
import { remoteJson } from "../src/lib/remote-json.js";
import { createEventStore } from "../src/services/event-store.js";
import { createNoteStats } from "../src/services/note-stats.js";
import { guardedWebSocket } from "../src/services/guarded-socket.js";
import { boundedPool } from "../src/services/relay-policy.js";
import { threadLayout, createThreadLoader } from "../src/services/thread.js";
const key = generateSecretKey(),
  other = generateSecretKey();
const sign = (
  kind = 1,
  tags = [],
  content = "",
  author = key,
  created_at = 100,
) => finalizeEvent({ kind, tags, content, created_at }, author);

test("resource limits reject oversized or malformed signed event fields before hashing", () => {
  const valid = sign();
  assert.equal(verifyNostrEvent(valid), true);
  for (const patch of [
    { content: "x".repeat(MAX_EVENT_CHARS + 1) },
    { tags: Array.from({ length: 2001 }, () => []) },
    { tags: [["e", {}]] },
    { kind: -1 },
    { created_at: Number.MAX_SAFE_INTEGER },
  ])
    assert.equal(verifyNostrEvent({ ...valid, ...patch }), false);
  assert.equal(
    verifyNostrEvent({
      ...valid,
      content: "changed after cached verification",
    }),
    false,
  );
});

test("event storage stays bounded and retains author-bound tombstones after normal event eviction", () => {
  const store = createEventStore({
    maxEvents: 3,
    maxChars: 2000,
    maxDeletions: 2,
  });
  const note = sign(1, [], "removed");
  store.put(note);
  store.put(sign(5, [["e", note.id]]));
  for (let i = 0; i < 10; i++) store.put(sign(1, [], "note " + i));
  assert.ok(store.events.size <= 3);
  assert.ok(store.sizeChars <= 2000);
  store.put(note);
  assert.equal(store.isDeleted(note), true);
  assert.equal(
    store.values().some((e) => e.id === note.id),
    false,
  );
});

test("indexed counts deduplicate people and invalidate after signed deletions", () => {
  const store = createEventStore();
  const stats = createNoteStats({
    store,
    pool: {},
    getRelays: () => [],
    onChange() {},
  });
  const note = sign(),
    like = sign(7, [["e", note.id]], "+");
  stats.ingest(like);
  stats.ingest(sign(7, [["e", note.id]], "+", key, 101));
  stats.ingest(sign(7, [["e", note.id]], "+", other));
  assert.equal(stats.counts(note.id).reactions, 2);
  store.put(sign(5, [["e", like.id]], "", other));
  assert.equal(stats.counts(note.id).reactions, 2);
  const own = stats.own(note.id, like.pubkey, 7);
  store.put(
    sign(
      5,
      own.map((e) => ["e", e.id]),
    ),
  );
  assert.equal(stats.counts(note.id).reactions, 1);
  assert.equal(stats.own(note.id, like.pubkey, 7).length, 0);
});

class Socket {
  constructor() {
    this.readyState = 1;
    Socket.last = this;
  }
  send() {}
  close(code) {
    // As in browsers: only 1000 and 3000-4999 are accepted, anything else throws and leaves the socket open.
    if (code !== undefined && code !== 1000 && (code < 3000 || code > 4999))
      throw new DOMException("invalid close code", "InvalidAccessError");
    this.code = code;
    this.readyState = 3;
    this.onclose?.({ code });
  }
}
test("socket guards preserve protocol order, close oversized queues and enforce cooldown", async () => {
  const Guard = guardedWebSocket(Socket, { maxFrame: 32, maxQueued: 2 });
  const socket = new Guard("wss://relay.example");
  const received = [];
  socket.onmessage = (e) => received.push(e.data);
  Socket.last.onmessage({ data: "EVENT" });
  Socket.last.onmessage({ data: "EOSE" });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(received, ["EVENT", "EOSE"]);
  // One oversized frame is dropped; the relay stays connected for every other subscription.
  Socket.last.onmessage({ data: "x".repeat(33) });
  assert.equal(socket.readyState, 1);
  assert.equal(socket.dropped, 1);
  Socket.last.onmessage({ data: "EVENT" });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(received, ["EVENT", "EOSE", "EVENT"]);
  // A flood closes it, with a code browsers accept.
  for (let i = 0; i < 3; i++) Socket.last.onmessage({ data: "EVENT" });
  assert.equal(socket.readyState, 3);
  assert.equal(Socket.last.code, 4009);
  assert.equal(socket.bytes, 0);
  assert.throws(() => new Guard("wss://relay.example"), /sospeso/);
  const noisy = new Guard("wss://other.example");
  for (let i = 0; i < 3; i++) Socket.last.onmessage({ data: "EVENT" });
  assert.equal(noisy.readyState, 3);
});

test("remote JSON uses no credentials/referrer/redirect and cancels oversized streams", async () => {
  let cancelled = false,
    calls = 0;
  await assert.rejects(
    remoteJson("https://service.example/data", {
      maxBytes: 16,
      fetchImpl: async (url, options) => {
        calls++;
        assert.equal(options.credentials, "omit");
        assert.equal(options.redirect, "error");
        assert.equal(options.referrerPolicy, "no-referrer");
        assert.ok(options.signal);
        return new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(new Uint8Array(32));
            },
            cancel() {
              cancelled = true;
            },
          }),
        );
      },
    }),
    /troppo grande/,
  );
  assert.equal(cancelled, true);
  for (const url of [
    "https://127.1/a",
    "https://[::1]/a",
    "https://10.1.1.1/a",
    "https://private.local/a",
    "https://googleapis.com/a",
  ]) {
    assert.equal(publicNetworkUrl(url), null);
    await assert.rejects(
      remoteJson(url, {
        fetchImpl: () => {
          calls++;
        },
      }),
      /non consentito/,
    );
  }
  assert.equal(calls, 1);
});

test("long relay subscriptions rotate internal deduplication state with a bounded recent history", async () => {
  const requests = [];
  const raw = {
    seenOn: new Map(),
    subscribeMany(urls, filter, handlers) {
      const request = { handlers, closed: false };
      requests.push(request);
      return {
        close() {
          request.closed = true;
        },
      };
    },
  };
  const pool = boundedPool(raw, ["wss://relay.example"]);
  const sub = pool.subscribeMany(
    ["wss://relay.example"],
    { kinds: [1] },
    { onevent() {} },
  );
  for (let i = 0; i < 4000; i++)
    requests[0].handlers.onevent({ id: String(i) });
  requests[0].handlers.oneose();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(requests.length, 2);
  requests[1].handlers.oneose();
  assert.equal(requests[0].closed, true);
  assert.equal(requests[1].handlers.alreadyHaveEvent("3999"), true);
  for (let i = 0; i < 11000; i++) raw.seenOn.set(String(i), new Set());
  assert.equal(raw.seenOn.size, 10000);
  sub.close();
});

test("large relay history rotates once into a live stream instead of replaying forever while idle", async () => {
  const requests = [], delivered = [];
  const raw = {
    subscribeMany(urls, filter, handlers) {
      const request = { filter, wireFilter: { ...filter }, handlers, closed: false };
      requests.push(request);
      queueMicrotask(() => {
        if (filter.limit !== 0) for (let i = 0; i < 5000 && !request.closed; i++)
          if (!handlers.alreadyHaveEvent(String(i))) handlers.onevent({ id: String(i), created_at: i });
        if (!request.closed) handlers.oneose();
      });
      return { close() { request.closed = true; } };
    },
  };
  const pool = boundedPool(raw, ["wss://relay.example"]);
  const sub = pool.subscribeMany(["wss://relay.example"], { kinds: [1059], limit: 1000 }, { onevent: (e) => delivered.push(e.id) });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(requests.length, 2);
  assert.equal(delivered.length, 5000);
  assert.equal(requests[0].closed, true);
  assert.equal(requests[1].wireFilter.limit, 0);
  assert.equal(requests[1].filter.limit, 1000, "socket reconnects can still recover offline messages");
  requests[1].handlers.onevent({ id: "backdated-new-wrap", created_at: 1 });
  assert.equal(delivered.at(-1), "backdated-new-wrap");
  sub.close();
});

test("rotation waits for stored history and overlaps streams until the replacement is ready", async () => {
  const requests = [], delivered = [];
  const pool = boundedPool({ subscribeMany(urls, filter, handlers) {
    const request = { filter, handlers, closed: false }; requests.push(request);
    return { close() { request.closed = true; } };
  } }, ["wss://relay.example"]);
  const sub = pool.subscribeMany(["wss://relay.example"], { kinds: [1], limit: 1000 }, { onevent: (e) => delivered.push(e.id) });
  for (let i = 0; i < 4000; i++) requests[0].handlers.onevent({ id: String(i) });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(requests.length, 1, "history is not interrupted");
  requests[0].handlers.oneose();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(requests.length, 2);
  assert.equal(requests[0].closed, false, "the old stream still covers the handoff");
  requests[0].handlers.onevent({ id: "during-handoff" });
  requests[1].handlers.onevent({ id: "during-handoff" });
  assert.equal(delivered.filter((id) => id === "during-handoff").length, 1);
  requests[1].handlers.oneose();
  assert.equal(requests[0].closed, true);
  requests[0].handlers.onevent({ id: "obsolete" });
  assert.equal(delivered.includes("obsolete"), false);
  pool.selectRelays(["wss://other.example"]);
  assert.equal(requests.at(-1).filter.limit, 1000, "an explicit relay change still fetches history");
  sub.close();
});

test("thread branches have stable depths, handle cycles and discard an old navigation response", async () => {
  const root = sign(),
    a = sign(1, [["e", root.id]], "a"),
    b = sign(1, [["e", a.id]], "b");
  const rows = threadLayout([root, a, b], root.id);
  assert.deepEqual(
    rows.map((r) => r.depth),
    [0, 1, 2],
  );
  assert.deepEqual(
    threadLayout([root, a, b], a.id).map((r) => r.relation),
    ["ancestor", "selected", "reply"],
  );
  const cyclic = [
    { id: "a".repeat(64), tags: [["e", "b".repeat(64)]], created_at: 1 },
    { id: "b".repeat(64), tags: [["e", "a".repeat(64)]], created_at: 2 },
  ];
  assert.ok(threadLayout(cyclic, "a".repeat(64)).length <= 2);
  // A reply whose direct parent is missing stays attached to the known root instead of disappearing.
  const orphanParent = "c".repeat(64);
  const orphan = sign(
    1,
    [
      ["e", root.id, "", "root"],
      ["e", orphanParent, "", "reply"],
    ],
    "orphan",
    key,
    200,
  );
  const withOrphan = threadLayout([root, orphan], root.id);
  assert.equal(withOrphan.length, 2);
  assert.equal(withOrphan[1].event.id, orphan.id);
  assert.equal(withOrphan[1].depth, 1);
  assert.equal(withOrphan[1].missingParent, orphanParent);
  let finish;
  const received = [];
  const loader = createThreadLoader({
    pool: {
      querySync: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    },
    getRelays: () => [],
    receive: (e) => received.push(e),
  });
  const opening = loader.open(root.id);
  loader.stop();
  finish([root]);
  await opening;
  assert.deepEqual(received, []);
  assert.equal(loader.ids.size, 0);
});
