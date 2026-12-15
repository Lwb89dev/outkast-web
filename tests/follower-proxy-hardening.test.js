import { test } from "node:test";
import assert from "node:assert/strict";
import { createProfileCountsProxy } from "../scripts/profile-counts-proxy.mjs";
import njs from "../deploy/profile-counts.js";
import policy from "../deploy/profile-counts-policy.js";
import { renderStaticConfig } from "../scripts/render-static-config.mjs";

const key = "a".repeat(64), json = { "content-type": "application/json" };
const request = (pubkey = key, extra = {}) => ({ method: "GET", url: `/api/profile-counts?pubkey=${pubkey}`, ...extra });
const response = () => ({ statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(body) { this.body = body; } });
function fixture(adapter, fetchImpl, options = {}) {
  if (adapter === "vite") {
    const handle = createProfileCountsProxy({ fetchImpl, ...options });
    return async (req = request()) => { const res = response(); await handle(req, res, () => assert.fail()); return res; };
  }
  const handle = njs.createHandler({ fetchImpl, cache: policy.createMemoryStore(400, options),
    control: policy.createMemoryStore(17, { ...options, evict: false }), ...options });
  return async (req = request()) => {
    const res = response();
    const r = { method: req.method, variables: { args: req.url.split("?")[1] }, headersOut: {},
      return(status, body) { res.statusCode = status; res.body = body; } };
    await handle(r);
    for (const [k, v] of Object.entries(r.headersOut)) res.setHeader(k, v);
    return res;
  };
}
const cases = [
  ["active HTML", () => new Response('<script>alert(1)</script>', { headers: { "content-type": "text/html" } })],
  ["JavaScript", () => new Response('alert(1)', { headers: { "content-type": "application/javascript" } })],
  ["HTML disguised as JSON", () => new Response('<script>alert(1)</script>', { headers: json })],
  ["malformed JSON", () => new Response('{"followers":', { headers: json })],
  ["wrong field type", () => new Response('{"followers":"<script>alert(1)</script>"}', { headers: json })],
  ["array", () => new Response('[{"followers":1726}]', { headers: json })],
  ["null", () => new Response('null', { headers: json })],
  ["negative", () => new Response('{"followers":-1}', { headers: json })],
  ["fraction", () => new Response('{"followers":1.5}', { headers: json })],
  ["unsafe integer", () => new Response('{"followers":9007199254740992}', { headers: json })],
  ["missing count", () => new Response('{}', { headers: json })],
  ["oversized streamed body", () => new Response('{"followers":1726,"extra":"' + 'x'.repeat(policy.MAX_BYTES) + '"}', { headers: json })],
  ["oversized UTF-8 bytes", () => new Response('{"followers":1726,"extra":"' + '😀'.repeat(5000) + '"}', { headers: json })],
  ["oversized content length", () => new Response('{"followers":1726}', { headers: { ...json, "content-length": "17000" } })],
  ["invalid UTF-8", () => new Response(new Uint8Array([0xff, 0xfe]), { headers: json })],
  ["unsupported encoding", () => new Response('{"followers":1726}', { headers: { ...json, "content-encoding": "gzip" } })],
  ["redirect", () => new Response('<script>alert(1)</script>', { status: 302, headers: { location: "https://evil.example/", "set-cookie": "bad=1" } })],
  ["upstream failure", () => new Response('private debug output', { status: 503 })],
];
for (const adapter of ["vite", "njs"]) {
  for (const [name, upstream] of cases) test(`${adapter}: ${name} is rejected without upstream data or headers`, async () => {
    const invoke = fixture(adapter, async () => upstream());
    const res = await invoke();
    assert.equal(res.statusCode, 502);
    assert.equal(res.body, "{}");
    assert.equal(res.headers["content-type"], "application/json");
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["cache-control"], "no-store");
    for (const header of ["set-cookie", "location", "www-authenticate", "refresh", "access-control-allow-origin"])
      assert.equal(res.headers[header], undefined);
  });
  test(`${adapter}: valid numbers are sanitized; no IP, cookies, credentials, referrer or private data is forwarded`, async () => {
    const calls = [];
    const invoke = fixture(adapter, async (...args) => {
      calls.push(args);
      return new Response('{"followers":0,"html":"<script>alert(1)</script>","__proto__":{"admin":true}}', { headers: {
        ...json, "set-cookie": "bad=1", "location": "https://evil.example/", "refresh": "0;url=https://evil.example/",
        "content-security-policy": "script-src *", "access-control-allow-origin": "*", "x-accel-redirect": "/.env",
      } });
    });
    const res = await invoke(request(key, { headers: { cookie: "synthetic", authorization: "synthetic", "x-forwarded-for": "192.0.2.1" }, socket: { remoteAddress: "192.0.2.2" }, body: "synthetic private data" }));
    assert.equal(res.statusCode, 200);
    assert.equal(res.body, '{"followers":0}');
    assert.equal(calls[0][0], policy.UPSTREAM + key);
    assert.deepEqual(calls[0][1].headers, policy.HEADERS);
    assert.equal(calls[0][1].body, undefined);
    for (const header of ["set-cookie", "location", "refresh", "content-security-policy", "access-control-allow-origin", "x-accel-redirect"])
      assert.equal(res.headers[header], undefined);
  });
  test(`${adapter}: concurrent requests share one upstream call and sanitized cache entry`, async () => {
    let calls = 0, release;
    const entered = new Promise((resolve) => { release = resolve; });
    const invoke = fixture(adapter, async () => { calls++; await entered; return new Response('{"followers":1726}', { headers: json }); });
    const first = invoke(), second = invoke();
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(calls, 1);
    release();
    const replies = await Promise.all([first, second]);
    assert.deepEqual(replies.map((r) => r.body), ['{"followers":1726}', '{"followers":1726}']);
    assert.equal((await invoke()).statusCode, 200);
    assert.equal(calls, 1);
  });
  test(`${adapter}: failures back off exponentially across keys and a later success resets the circuit`, async () => {
    let time = 1700000000000, calls = 0, healthy = false;
    const invoke = fixture(adapter, async () => { calls++; if (!healthy) throw new Error("offline"); return new Response('{"followers":1726}', { headers: json }); }, { now: () => time });
    for (const delay of [5, 10, 20, 40, 80, 160, 300, 300]) {
      const failed = await invoke();
      assert.equal(failed.statusCode, 502);
      assert.equal(failed.headers["retry-after"], String(delay));
      const before = calls;
      assert.equal((await invoke(request("b".repeat(64)))).statusCode, 503);
      assert.equal(calls, before);
      time += delay * 1000;
    }
    healthy = true;
    assert.equal((await invoke()).statusCode, 200);
    healthy = false;
    assert.equal((await invoke(request("b".repeat(64)))).headers["retry-after"], "5");
  });
  test(`${adapter}: total deadline bounds a stalled upstream and failures do not cache as zero`, async () => {
    const invoke = fixture(adapter, () => new Promise(() => {}), { timeoutMs: 15 });
    const res = await invoke();
    assert.equal(res.statusCode, 502);
    assert.equal(res.body, "{}");
    assert.equal((await invoke()).statusCode, 503);
  });
  test(`${adapter}: successful cache entries expire after five minutes`, async () => {
    let time = 1700000000000, calls = 0;
    const invoke = fixture(adapter, async () => new Response(JSON.stringify({ followers: ++calls }), { headers: json }), { now: () => time });
    assert.equal((await invoke()).body, '{"followers":1}');
    time += policy.CACHE_MS - 1;
    assert.equal((await invoke()).body, '{"followers":1}');
    time++;
    assert.equal((await invoke()).body, '{"followers":2}');
  });
}
test("bounded stores evict cached entries but never evict active locks, and release expired entries", () => {
  let time = 0;
  const cache = policy.createMemoryStore(400, { now: () => time });
  for (let i = 0; i < 1000; i++) cache.set(String(i), "1", 100);
  assert.equal(cache.size(), 400);
  assert.equal(cache.get("0"), undefined);
  const locks = policy.createMemoryStore(2, { now: () => time, evict: false });
  locks.add("a", "1", 100); locks.add("b", "1", 100);
  assert.throws(() => locks.add("c", "1", 100));
  assert.equal(locks.get("a"), "1");
  time = 101;
  assert.equal(locks.add("c", "1", 100), true);
  assert.equal(locks.size(), 1);
});
test("API rate limits ignore spoofed forwarding headers and leave static requests untouched", async () => {
  let time = 0, calls = 0;
  const handler = createProfileCountsProxy({ now: () => time, fetchImpl: async () => { calls++; return new Response('{"followers":1726}', { headers: json }); } });
  for (let i = 0; i < 12; i++) {
    const res = response();
    await handler(request(key, { socket: { remoteAddress: "192.0.2.1" }, headers: { "x-forwarded-for": "192.0.2." + (i + 2) } }), res, () => assert.fail());
    assert.equal(res.statusCode, i < 10 ? 200 : 429);
  }
  assert.equal(calls, 1);
  let staticRequests = 0;
  for (let i = 0; i < 200; i++) await handler({ url: "/assets/app.js" }, {}, () => { staticRequests++; });
  assert.equal(staticRequests, 200);
  time = 1000;
  const res = response();
  await handler(request(), res, () => assert.fail());
  assert.equal(res.statusCode, 200);
});
test("production static-only rollback and optional njs rendering preserve CSP and separate API budgets", () => {
  const base = renderStaticConfig();
  assert.match(base, /return 503 '\{\}';/);
  assert.doesNotMatch(base, /proxy_pass|load_module/);
  const conf = renderStaticConfig({ njsModule: "/modules/ngx_http_js_module.so", caBundle: "/certs/ca.pem", resolver: "127.0.0.1" });
  assert.match(conf, /js_content follower_index.handle;/);
  assert.match(conf, /js_engine qjs;/);
  assert.match(conf, /js_fetch_max_response_buffer_size 16k;/);
  assert.match(conf, /js_fetch_verify on;/);
  assert.match(conf, /js_shared_dict_zone zone=follower_cache:1m timeout=5m evict;/);
  const api = conf.slice(conf.indexOf("location = /api/profile-counts"), conf.indexOf("location = / {"));
  assert.match(api, /limit_req zone=index_per_ip/);
  assert.match(api, /limit_conn index_origin 16/);
  assert.doesNotMatch(api, /zone=per_ip|limit_conn (connections|origin) |add_header|proxy_pass/);
  assert.equal(conf.match(/add_header Content-Security-Policy[^\n]+/)[0], base.match(/add_header Content-Security-Policy[^\n]+/)[0]);
  assert.throws(() => renderStaticConfig({ njsModule: "/modules/njs.so" }));
  assert.throws(() => renderStaticConfig({ njsModule: "/bad\npath", caBundle: "/certs/ca.pem", resolver: "127.0.0.1" }));
});
test("the global API bucket bounds rotating addresses without spending static budgets", async () => {
  const handler = createProfileCountsProxy({ now: () => 0, fetchImpl: async () => new Response('{"followers":1}', { headers: json }) });
  for (let i = 0; i < 40; i++) {
    const res = response();
    await handler(request(key, { socket: { remoteAddress: "192.0.2." + (i + 1) } }), res, () => assert.fail());
    assert.equal(res.statusCode, i < 30 ? 200 : 429);
  }
  let next = false;
  await handler({ url: "/logo.png" }, {}, () => { next = true; });
  assert.equal(next, true);
});
test("a timed-out transport keeps its key lock until it settles and late results are never cached", async () => {
  let time = 0, calls = 0, release;
  const cache = policy.createMemoryStore(400, { now: () => time });
  const control = policy.createMemoryStore(17, { now: () => time, evict: false });
  const gateway = policy.createGateway({ cache, control, now: () => time, timeoutMs: 10, pollMs: 1,
    pause: async () => { time++; }, fetchCount: () => { calls++; return new Promise((resolve) => { release = resolve; }); },
  });
  assert.equal((await gateway.lookup(key)).status, 502);
  // Keep the live lease fresh just as the real transport's timer does.
  time = 5000;
  control.set("key:" + key, "1", 8000);
  assert.equal((await gateway.lookup(key)).status, 503);
  assert.equal(calls, 1);
  release(1726);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(control.get("key:" + key), undefined);
  assert.equal(cache.get(key), undefined);
});
