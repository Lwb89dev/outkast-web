import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSecretKey, getPublicKey, finalizeEvent } from "nostr-tools";
import { createEventStore } from "../src/services/event-store.js";
import { summarizeInteractions } from "../src/services/note-stats.js";
import { threadOrder, createThreadLoader } from "../src/services/thread.js";
import { createPager } from "../src/services/pager.js";
import { createNotificationState } from "../src/services/notification-state.js";
import { createProfileDiscovery } from "../src/services/profile-discovery.js";
import { createPublisher } from "../src/services/publisher.js";
import { createRelayAccess } from "../src/services/relay-access.js";
const key = generateSecretKey(),
  otherKey = generateSecretKey(),
  pubkey = getPublicKey(key),
  other = getPublicKey(otherKey);
const sign = (kind, tags = [], created_at = 100, content = "", k = key) =>
  finalizeEvent({ kind, tags, created_at, content }, k);

test("deletions are author-bound, survive out-of-order arrival and do not resurrect older article versions", () => {
  const store = createEventStore(),
    note = sign(1),
    foreign = sign(5, [["e", note.id]], 200, "", otherKey);
  store.put(foreign);
  store.put(note);
  assert.equal(store.isDeleted(note), false);
  const deletion = sign(5, [["e", note.id]], 201);
  store.put(deletion);
  assert.equal(store.isDeleted(note), true);
  const old = sign(30023, [["d", "post"]], 50),
    latest = sign(30023, [["d", "post"]], 80),
    future = sign(30023, [["d", "post"]], 150);
  store.put(sign(5, [["a", `30023:${pubkey}:post`]], 100));
  store.put(old);
  store.put(latest);
  store.put(future);
  assert.equal(store.visible(old), false);
  assert.equal(store.visible(latest), false);
  assert.equal(store.visible(future), true);
  const first = sign(1, [], 100, "later arrival");
  store.put(sign(5, [["e", first.id]], 200));
  store.put(first);
  assert.equal(store.isDeleted(first), true);
});
test("interaction cancellation removes only the author’s reactions and reposts", () => {
  const note = sign(1),
    like = sign(7, [["e", note.id]], 101, "+"),
    repost = sign(6, [["e", note.id]], 102),
    otherLike = sign(7, [["e", note.id]], 103, "+", otherKey),
    deleted = sign(
      5,
      [
        ["e", like.id],
        ["e", repost.id],
      ],
      110,
    );
  assert.deepEqual(
    summarizeInteractions([like, repost, otherLike, deleted], note.id),
    { reactions: 1, reposts: 0, replies: 0 },
  );
});
test("thread loads ancestors, descendants and missing-parent status without signing", async () => {
  const root = sign(1, [], 100, "root"),
    reply = sign(1, [["e", root.id, "", "root"]], 101, "reply"),
    child = sign(
      1,
      [
        ["e", root.id, "", "root"],
        ["e", reply.id, "", "reply"],
      ],
      102,
      "child",
    );
  const data = [root, reply, child],
    received = [];
  const pool = {
    querySync: async (urls, filter) =>
      data.filter((e) =>
        filter.ids
          ? filter.ids.includes(e.id)
          : e.tags.some((t) => t[0] === "e" && filter["#e"].includes(t[1])),
      ),
    subscribeMany(urls, filter, h) {
      data
        .filter((e) =>
          e.tags.some((t) => t[0] === "e" && filter["#e"].includes(t[1])),
        )
        .forEach(h.onevent);
      return { close() {} };
    },
  };
  const loader = createThreadLoader({
    pool,
    getRelays: () => [],
    receive: (e) => received.push(e),
  });
  await loader.open(reply.id);
  const ordered = threadOrder(
    [...new Map(received.map((e) => [e.id, e])).values()],
    reply.id,
  );
  assert.deepEqual(
    ordered.map((e) => e.id),
    [root.id, reply.id, child.id],
  );
  await loader.open("ab".repeat(32));
  assert.ok(loader.missing.has("ab".repeat(32)));
  loader.stop();
});
test("history uses independent relay cursors, retains equal timestamps and retries failures", async () => {
  const data = {
    a: [
      { id: "a1", created_at: 10 },
      { id: "a2", created_at: 10 },
      { id: "a3", created_at: 9 },
    ],
    b: [{ id: "b1", created_at: 8 }],
  };
  let failed = true;
  const received = [];
  const pool = {
    querySync: async ([url], f) => {
      if (url === "b" && failed) {
        failed = false;
        throw new Error("offline");
      }
      return data[url]
        .filter((e) => f.until === undefined || e.created_at <= f.until)
        .slice(0, Math.min(f.limit, 2));
    },
  };
  const pager = createPager({
    pool,
    getRelays: () => ["a", "b"],
    filter: {},
    pageSize: 2,
    onEvent: (e) => received.push(e.id),
  });
  const first = await pager.more();
  assert.equal(first.failures.length, 1);
  for (let i = 0; i < 5; i++) await pager.more();
  assert.deepEqual(new Set(received), new Set(["a1", "a2", "a3", "b1"]));
  assert.equal(received.length, 4);
});
test("notification read state is separate per account", () => {
  const values = new Map(),
    storage = {
      getItem: (k) => values.get(k),
      setItem: (k, v) => values.set(k, v),
    };
  let identity = pubkey;
  const state = createNotificationState({
    storage,
    getIdentity: () => identity,
  });
  state.load();
  state.mark(["one"]);
  assert.equal(state.count([{ id: "one" }, { id: "two" }]), 1);
  identity = other;
  state.load();
  assert.equal(state.isRead("one"), false);
  identity = pubkey;
  state.load();
  assert.equal(state.isRead("one"), true);
});
test("NIP-05 lookup forbids redirects and never changes the key being followed", async () => {
  const discovery = createProfileDiscovery({
    pool: {},
    getRelays: () => [],
    fetchImpl: async (url, options) => {
      assert.equal(options.redirect, "error");
      assert.equal(new URL(url).searchParams.get("name"), "alice");
      return {
        ok: true,
        json: async () => ({
          names: { alice: pubkey },
          relays: { [pubkey]: ["wss://example.org", "javascript:alert(1)"] },
        }),
      };
    },
  });
  assert.equal((await discovery.resolve("alice@example.org")).pubkey, pubkey);
  assert.equal(await discovery.verify("alice@example.org", other), false);
  assert.deepEqual((await discovery.resolve("alice@example.org")).relays, [
    "wss://example.org/",
  ]);
  await assert.rejects(discovery.resolve("alice@evil/path"));
});
test("partial publication retries the same event only on failed relays and refuses an old session", async () => {
  let session = 1,
    failed = true;
  const calls = [];
  const pool = {
    publish([url], event) {
      calls.push([url, event.id]);
      return [
        url === "b" && failed
          ? Promise.reject(new Error("offline"))
          : Promise.resolve("ok"),
      ];
    },
  };
  const publisher = createPublisher({
    pool,
    getIdentity: () => pubkey,
    getSession: () => session,
  });
  const event = sign(1);
  const job = await publisher.send(event, ["a", "b"]);
  assert.equal(job.status, "partial");
  failed = false;
  await publisher.retry(event.id);
  assert.deepEqual(
    calls.map((c) => c[0]),
    ["a", "b", "b"],
  );
  session++;
  await assert.rejects(publisher.retry(event.id), /Sessione/);
});
test("discovered relays cannot trigger authentication before explicit per-account approval", async () => {
  const values = new Map(),
    storage = {
      getItem: (k) => values.get(k),
      setItem: (k, v) => values.set(k, v),
    };
  let identity = pubkey,
    signatures = 0;
  const access = createRelayAccess({
    storage,
    getIdentity: () => identity,
    getSession: () => 1,
    getSigner: () => ({
      signEvent: async (e) => {
        signatures++;
        return finalizeEvent(e, key);
      },
    }),
    pool: {
      ensureRelay: async () => ({
        auth: async (sign) =>
          sign({
            kind: 22242,
            created_at: 100,
            tags: [
              ["relay", "wss://example.org/"],
              ["challenge", "random"],
            ],
            content: "",
          }),
      }),
    },
  });
  assert.equal(access.handler("wss://example.org"), null);
  assert.equal(signatures, 0);
  await access.approve("wss://example.org");
  assert.equal(signatures, 1);
  assert.equal(typeof access.handler("wss://example.org"), "function");
  identity = other;
  assert.equal(access.handler("wss://example.org"), null);
});
