import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync as readText } from "node:fs";
import {
  generateSecretKey,
  getPublicKey,
  finalizeEvent,
  getEventHash,
} from "nostr-tools";
import { createProfiles, avatarUrl } from "../src/services/profiles.js";
import { buildTrust } from "../src/services/social-graph.js";
import { rankFeed, proofOfWork } from "../src/services/feed-policy.js";
import { boundedPool } from "../src/services/relay-policy.js";
import {
  validateMined,
  leadingBits,
} from "../src/services/mining-validation.js";
import { detectLanguage, LANGUAGES } from "../src/i18n/index.js";
const now = Math.floor(Date.now() / 1000),
  a = generateSecretKey(),
  b = generateSecretKey(),
  c = generateSecretKey(),
  d = generateSecretKey();
const pk = (key) => getPublicKey(key);
const event = (key, kind, tags = [], content = "", time = now) =>
  finalizeEvent({ kind, tags, content, created_at: time }, key);
test("profile requests batch metadata, return on first event, and reload only verified cache", async () => {
  let request,
    finish,
    changed = [];
  const data = new Map();
  const storage = {
    getItem: (k) => data.get(k) || null,
    setItem: (k, v) => data.set(k, v),
  };
  const pool = {
    subscribeMany(urls, filter, handlers) {
      request = { urls, filter };
      finish = handlers;
      return { close() {} };
    },
  };
  const profiles = createProfiles({
    pool,
    getRelays: () => ["wss://relay.example"],
    storage,
    onChange: (key) => changed.push(key),
  });
  const first = profiles.request(pk(a)),
    second = profiles.request(pk(b));
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(request.filter.authors.length, 2);
  const signed = event(
    a,
    0,
    [],
    JSON.stringify({ name: "Sofia", picture: "https://example.org/a.png" }),
  );
  finish.onevent(signed);
  assert.equal((await first).name, "Sofia");
  assert.deepEqual(changed, [pk(a)]);
  finish.oneose();
  await second;
  const reloaded = createProfiles({ pool, getRelays: () => [], storage });
  assert.equal(reloaded.profiles.get(pk(a)).name, "Sofia");
  const bad = { ...signed, content: '{"name":"forged"}' };
  assert.equal(reloaded.ingest(bad), false);
  assert.equal(avatarUrl("javascript:alert(1)"), null);
  assert.equal(avatarUrl("https://googleusercontent.com/a"), null);
  assert.equal(avatarUrl("https://127.0.0.1/a"), null);
});
test("WoT uses latest signed lists and independent endorsers, excluding duplicate and forged links", () => {
  const direct = new Set([pk(b), pk(c)]);
  const lists = [
    event(b, 3, [
      ["p", pk(d)],
      ["p", pk(d)],
    ]),
    event(c, 3, [["p", pk(d)]]),
  ];
  const graph = buildTrust(pk(a), direct, lists, 2);
  assert.equal(graph.second.has(pk(d)), true);
  assert.equal(graph.endorsements.get(pk(d)).size, 2);
  const newer = event(c, 3, [], "", now + 1);
  assert.equal(
    buildTrust(pk(a), direct, [...lists, newer], 2).second.has(pk(d)),
    false,
  );
  assert.equal(
    buildTrust(pk(a), direct, [{ ...lists[0], pubkey: pk(c) }], 1).second.size,
    0,
  );
});
test("home, following, friend-of-friend and trending apply trust and rank distinct verified actors", () => {
  const notes = [
    event(b, 1, [], "Friend", now - 200),
    event(c, 1, [], "Second hop", now - 100),
    event(d, 1, [], "Outside", now - 10),
  ];
  const graph = buildTrust(pk(a), [pk(b)], [event(b, 3, [["p", pk(c)]])]);
  const activity = [
    event(a, 7, [["e", notes[1].id]], "+"),
    event(b, 7, [["e", notes[1].id]], "+"),
  ];
  const base = {
    identity: pk(a),
    follows: new Set([pk(b)]),
    graph,
    events: activity,
  };
  assert.deepEqual(
    new Set(rankFeed(notes, base).map((e) => e.pubkey)),
    new Set([pk(b), pk(c)]),
  );
  assert.deepEqual(
    rankFeed(notes, { ...base, mode: "following" }).map((e) => e.pubkey),
    [pk(b)],
  );
  assert.deepEqual(
    rankFeed(notes, { ...base, mode: "wot" }).map((e) => e.pubkey),
    [pk(c)],
  );
  assert.deepEqual(
    rankFeed(notes, { ...base, mode: "trending" }).map((e) => e.pubkey),
    [pk(c)],
  );
  assert.equal(
    rankFeed(notes, { ...base, graph: buildTrust(pk(a), [], []) }).length,
    0,
  );
});
test("PoW checks the committed difficulty and exact payload before signing", () => {
  const template = {
    kind: 1,
    pubkey: pk(a),
    created_at: now,
    tags: [],
    content: "test mining",
  };
  const candidate = { ...template, tags: [["nonce", "0", "8"]] };
  let id;
  for (let n = 0; ; n++) {
    candidate.tags[0][1] = String(n);
    id = getEventHash(candidate);
    if (leadingBits(id) >= 8) break;
  }
  assert.equal(validateMined(template, candidate, id, 8), true);
  assert.equal(
    validateMined({ ...template, content: "changed" }, candidate, id, 8),
    false,
  );
  const signed = finalizeEvent(candidate, a);
  assert.equal(proofOfWork(signed), 8);
  assert.equal(proofOfWork({ ...signed, tags: [["nonce", "0", "32"]] }), 0);
});
test("relay policy caps connections, restarts subscriptions and never publishes to a foreign list", async () => {
  const requests = [],
    publishes = [],
    closed = [];
  const raw = {
    subscribeMany(urls, filter, options) {
      requests.push(urls);
      return {
        close() {
          closed.push(urls);
        },
      };
    },
    publish(urls) {
      publishes.push(urls);
      return [Promise.resolve()];
    },
    close() {},
  };
  const pool = boundedPool(raw, ["wss://one.example", "wss://two.example"]);
  const sub = pool.subscribeMany(["wss://foreign.example"], { kinds: [1] }, {});
  // One REQ per relay, never the foreign one.
  assert.deepEqual(requests.flat(), ["wss://one.example", "wss://two.example"]);
  await assert.rejects(
    Promise.any(pool.publish(["wss://foreign.example"], {})),
  );
  assert.equal(publishes.length, 0);
  pool.selectRelays(["wss://three.example"]);
  assert.equal(closed.length, 2, "both legs of the old selection closed");
  assert.deepEqual(requests.at(-1), ["wss://three.example"]);
  sub.close();
});
test("language selection covers every EU official language plus Chinese Japanese and Russian", () => {
  assert.equal(Object.keys(LANGUAGES).length, 27);
  assert.equal(detectLanguage(["xx", "zh-Hant-TW"]), "zh");
  assert.equal(detectLanguage(["ga-IE"]), "ga");
  assert.equal(detectLanguage(["mt-MT"]), "mt");
  assert.equal(detectLanguage(["xx"]), "en");
});

test("inbox routing reaches the exact requested public relays while feed routing stays restricted", async () => {
  const requests = [], published = [];
  const raw = {
    subscribeMany(urls) { requests.push(urls); return { close() {} }; },
    publish(urls) { published.push(urls); return [Promise.resolve()]; },
  };
  const feed = boundedPool(raw, ["wss://feed.example"]);
  const inbox = boundedPool(raw, [], { configuredOnly: false });
  const sub = inbox.subscribeMany(["wss://inbox.example", "ws://192.168.1.1", "wss://127.0.0.1"], { kinds: [1059] });
  assert.deepEqual(requests.at(-1), ["wss://inbox.example"]);
  await Promise.any(inbox.publish(["wss://recipient.example"], {}));
  assert.deepEqual(published.at(-1), ["wss://recipient.example"]);
  await assert.rejects(Promise.any(feed.publish(["wss://recipient.example"], {})));
  assert.equal(published.length, 1);
  sub.close();
});

test("all locale catalogs cover the UI and preserve placeholders and protocol names", async () => {
  const { readFileSync } = await import("node:fs");
  const source = JSON.parse(readFileSync("public/locales/it.json"));
  const keys = Object.keys(source).sort();
  for (const language of Object.keys(LANGUAGES)) {
    const catalog = JSON.parse(
      readFileSync("public/locales/" + language + ".json"),
    );
    assert.deepEqual(Object.keys(catalog).sort(), keys, language + " coverage");
    for (const key of keys) {
      assert.equal(typeof catalog[key], "string");
      assert.ok(catalog[key].trim(), language + ": " + key);
      assert.deepEqual(
        (catalog[key].match(/\{\d+\}/g) || []).sort(),
        (key.match(/\{\d+\}/g) || []).sort(),
        language + " placeholders: " + key,
      );
      for (const name of ["Nostr", "OUTKAST", "NWC", "Blossom", "BOLT11"])
        if (key.includes(name))
          assert.ok(
            catalog[key].includes(name),
            language + " protocol name: " + key,
          );
    }
  }
});

test("locale formatting does not reinterpret braces inside inserted values", async () => {
  const { setLanguage, translate } = await import("../src/i18n/index.js");
  const previous = globalThis.fetch;
  const source =
    "{0} risposte · {1} reazioni · {2} repost · {3} sat verificati";
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ [source]: "{3} | {0} | {1} | {2}" }),
  });
  try {
    await setLanguage("de", { persist: false });
    assert.equal(
      translate("{1} risposte · 2 reazioni · 3 repost · 4 sat verificati"),
      "4 | {1} | 2 | 3",
    );
  } finally {
    globalThis.fetch = previous;
    await setLanguage("it", { persist: false });
  }
});

test("templates come from the downloaded catalog, so the source list stays out of the startup bundle", async () => {
  const { setLanguage, translate } = await import("../src/i18n/index.js");
  const catalog = JSON.parse(readText("public/locales/en.json"));
  const key = "Caricamento {0} di {1}…";
  assert.equal(typeof catalog[key], "string");
  const previous = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => catalog });
  try {
    await setLanguage("en", { persist: false });
    assert.equal(translate("Caricamento 3 di 5…"), catalog[key].replace("{0}", "3").replace("{1}", "5"));
    await setLanguage("it", { persist: false });
    assert.equal(translate("Caricamento 3 di 5…"), "Caricamento 3 di 5…");
  } finally {
    globalThis.fetch = previous;
    await setLanguage("it", { persist: false });
  }
  assert.ok(!readText("src/i18n/index.js", "utf8").includes("source.json"));
});

test("a list of filters goes out as one multi-filter REQ per relay, each keeping its own limit", () => {
  const maps = [], singles = [];
  const raw = {
    subscribeMany(urls, filter) { singles.push([urls, filter]); return { close() {} }; },
    subscribeMap(requests, handlers) { maps.push({ requests, handlers }); return { close() {} }; },
  };
  const pool = boundedPool(raw, ["wss://one.example", "wss://two.example"]);
  const filters = [{ kinds: [1], "#p": ["a"], limit: 300 }, { kinds: [7], "#p": ["a"], limit: 200 }];
  const sub = pool.subscribeMany(["wss://one.example", "wss://two.example"], filters, { onevent() {} });
  assert.equal(singles.length, 0);
  assert.equal(maps.length, 2, "one REQ per relay");
  assert.deepEqual(maps.flatMap((m) => m.requests).map((r) => [r.url, r.filter.limit]), [
    ["wss://one.example", 300], ["wss://one.example", 200], ["wss://two.example", 300], ["wss://two.example", 200],
  ]);
  sub.close();
});
