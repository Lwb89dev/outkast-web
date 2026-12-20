import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localRelayUrl, bulkRelays, isLocalRelay } from "../src/lib/safe-url.js";
import { relaySelection, boundedPool, MAX_RELAYS } from "../src/services/relay-policy.js";
import { pollTemplate } from "../src/services/social-content.js";
import { requestZap } from "../src/services/zaps.js";

test("only loopback ws:// addresses can be a local relay", () => {
  for (const ok of ["ws://localhost:7777", "ws://127.0.0.1:4869", "ws://127.0.0.1", "ws://relay.localhost:8080", "ws://127.8.9.10:1"])
    assert.ok(localRelayUrl(ok), ok);
  assert.equal(localRelayUrl("ws://localhost:7777/"), "ws://localhost:7777");
  for (const bad of [
    "wss://localhost:7777", // wss goes through the public-relay rules
    "ws://192.168.1.10:7777", "ws://10.0.0.5", "ws://172.16.0.1", "ws://100.64.0.1", // other machines
    "ws://169.254.169.254", "ws://0.0.0.0:80", "ws://224.0.0.1", "ws://255.255.255.255", // special ranges / cloud metadata
    "ws://relay.example.org", "ws://8.8.8.8", "ws://[::1]:7777", "ws://[::ffff:127.0.0.1]",
    "ws://localhost.evil.example", "ws://127.0.0.1.evil.example", "ws://evil.example/localhost",
    "ws://user:pass@localhost:7777", "ws://localhost:7777#x", "ws://localhost:7777/?token=1",
    " ws://localhost:7777", "ws://localhost:7777\n", "ws://local host", "http://localhost", "javascript:alert(1)", "", null, 5,
  ])
    assert.equal(localRelayUrl(bad), null, String(bad));
  assert.equal(isLocalRelay("ws://localhost:1"), true);
  assert.equal(isLocalRelay("wss://relay.example.org"), false);
});

test("a ws:// relay is used only when the person's own allow-list names it", () => {
  const mine = ["ws://localhost:7777"];
  assert.deepEqual(relaySelection(["wss://relay.example.org", "ws://localhost:7777"], { local: mine }), [
    "wss://relay.example.org/".replace(/\/$/, ""),
    "ws://localhost:7777",
  ]);
  // The same URL coming from anywhere else (an event, a hint, a shared list) is dropped.
  assert.deepEqual(relaySelection(["ws://localhost:7777", "ws://localhost:9999", "ws://192.168.1.1"]), []);
  assert.deepEqual(relaySelection(["ws://localhost:9999", "ws://192.168.1.1"], { local: mine }), []);
  // A non-loopback address cannot be smuggled onto the allow-list either.
  assert.deepEqual(relaySelection(["ws://192.168.1.1:7777"], { local: ["ws://192.168.1.1:7777"] }), []);
});

test("there is no four-relay limit any more, only a sanity ceiling", () => {
  const many = Array.from({ length: 12 }, (_, i) => `wss://relay${i}.example.org`);
  assert.equal(relaySelection(many).length, 12);
  const absurd = Array.from({ length: 200 }, (_, i) => `wss://r${i}.example.org`);
  assert.equal(relaySelection(absurd).length, MAX_RELAYS);
});

test("the pool never lets a relay outside the selection reach the network", () => {
  const seen = { subscribed: [], published: [] };
  const raw = {
    seenOn: new Map(),
    subscribeMany: (urls) => (seen.subscribed.push(urls), { close() {} }),
    publish: (urls) => (seen.published.push(urls), [Promise.resolve("ok")]),
    close() {},
    destroy() {},
  };
  let local = ["ws://localhost:7777"];
  const pool = boundedPool(raw, ["wss://relay.example.org", "ws://localhost:7777"], { getLocal: () => local });
  assert.deepEqual(pool.selectedRelays(), ["wss://relay.example.org", "ws://localhost:7777"]);
  // One REQ per relay: what one call reaches is the union of its legs.
  const reached = (call) => {
    const from = seen.subscribed.length;
    call();
    return seen.subscribed.slice(from).flat();
  };
  assert.deepEqual(reached(() => pool.subscribeMany(["ws://192.168.1.50:7777", "ws://localhost:7777", "wss://other.example.org"], { kinds: [1] }, {})), ["ws://localhost:7777"], "only what the person selected");
  assert.deepEqual(reached(() => pool.subscribeMany(["ws://192.168.1.50:7777"], { kinds: [1] }, {})), ["wss://relay.example.org", "ws://localhost:7777"], "falls back to the selection, never to the stranger");
  pool.publish(["ws://169.254.169.254", "wss://relay.example.org"], { id: "x" });
  assert.deepEqual(seen.published.at(-1), ["wss://relay.example.org"]);
  // Removing the entry from the allow-list takes it out of the selection at the next change.
  local = [];
  assert.throws(() => pool.selectRelays(["ws://localhost:7777"]), /almeno un relay/);
});

test("a local relay is never written into something that leaves this computer", async () => {
  const relays = ["wss://relay.example.org", "ws://localhost:7777"];
  const poll = pollTemplate({ question: "Q?", options: "a\nb", ends: new Date(Date.now() + 3600e3).toISOString(), type: "singlechoice" }, "a".repeat(64), relays);
  assert.deepEqual(poll.tags.filter((t) => t[0] === "relay"), [["relay", "wss://relay.example.org/"]]);
  let signed;
  await requestZap({
    profile: { lud16: "x@example.org" }, recipient: "b".repeat(64), sats: 21, relays, identity: "a".repeat(64),
    signEvent: async (e) => ((signed = e), e), isCurrent: () => true,
    fetchImpl: async () => { throw new Error("stop before the network"); },
  }).catch(() => {});
  if (signed) assert.deepEqual(signed.tags.find((t) => t[0] === "relays"), ["relays", "wss://relay.example.org"]);
});

test("heavy bulk queries use a handful of relays, local first", () => {
  const list = [...Array.from({ length: 9 }, (_, i) => `wss://r${i}.example.org`), "ws://localhost:7777"];
  const chosen = bulkRelays(list);
  assert.equal(chosen.length, 6);
  assert.equal(chosen[0], "ws://localhost:7777");
});

test("the content security policy allows loopback websockets and nothing wider than before", () => {
  const html = readFileSync("dist/index.html", "utf8");
  const csp = html.match(/connect-src ([^;"]+)/)?.[1] || "";
  const sources = csp.trim().split(/\s+/);
  assert.deepEqual(sources, ["'self'", "https:", "wss:", "ws://localhost:*", "ws://127.0.0.1:*"]);
});
