import { test } from "node:test";
import assert from "node:assert/strict";
import { indexedFollowers } from "../src/services/follower-index.js";
import { createProfileCountsProxy } from "../scripts/profile-counts-proxy.mjs";

const key = "a".repeat(64);
test("the browser requests only a public profile key with no cookies, referrer or persistent HTTP cache", async () => {
  const calls = [];
  const fetchImpl = async (...args) => { calls.push(args); return new Response('{"followers":1726}'); };
  assert.equal(await indexedFollowers(key, { fetchImpl }), 1726);
  const [url, options] = calls[0];
  assert.equal(url, `/api/profile-counts?pubkey=${key}`);
  assert.equal(options.credentials, "omit");
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.equal(options.redirect, "error");
  assert.equal(options.cache, "no-store");
  assert.equal(await indexedFollowers("invalid", { fetchImpl }), undefined);
  assert.equal(calls.length, 1);
});

test("bad index payloads, oversized bodies and transport errors remain unknown", async () => {
  for (const body of ['{"followers":-1}', '{"followers":"1726"}', '{"followers":1.2}', '{"other":1726}', 'invalid', ' '.repeat(17000)])
    assert.equal(await indexedFollowers(key, { fetchImpl: async () => new Response(body) }), undefined);
  assert.equal(await indexedFollowers(key, { fetchImpl: async () => new Response("", { status: 503 }) }), undefined);
  assert.equal(await indexedFollowers(key, { fetchImpl: async () => { throw new Error("offline"); } }), undefined);
});

const response = () => ({ statusCode: 200, headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(body) { this.body = body; } });
test("the fixed proxy strips incoming credentials and returns only the follower number", async () => {
  const calls = [];
  const handler = createProfileCountsProxy({ fetchImpl: async (...args) => {
    calls.push(args); return new Response('{"followers":1726,"follows":639,"notes":2606}', { headers: { "content-type": "application/json" } });
  } });
  const res = response();
  await handler({ method: "GET", url: `/api/profile-counts?pubkey=${key}`, headers: { cookie: "private", authorization: "private" } }, res, () => assert.fail());
  assert.equal(res.body, '{"followers":1726}');
  assert.equal(calls[0][0], `https://nostrich.org/api/counts?pubkey=${key}`);
  assert.deepEqual(calls[0][1].headers, { Accept: "application/json", "Accept-Encoding": "identity" });
  assert.equal(calls[0][1].credentials, "omit");
  assert.equal(calls[0][1].redirect, "error");
  assert.equal(res.headers["Cache-Control"], "no-store");
});

test("the proxy rejects alternate destinations, extra parameters and write requests before contacting upstream", async () => {
  let requests = 0;
  const handler = createProfileCountsProxy({ fetchImpl: async () => { requests++; return new Response('{}'); } });
  for (const [method, url, status] of [
    ["POST", `/api/profile-counts?pubkey=${key}`, 405],
    ["GET", `/api/profile-counts?pubkey=${key}&url=https://other.example`, 400],
    ["GET", "/api/profile-counts?pubkey=invalid", 400],
    ["GET", "/api/profile-counts", 400],
  ]) {
    const res = response();
    await handler({ method, url }, res, () => assert.fail());
    assert.equal(res.statusCode, status);
  }
  assert.equal(requests, 0);
});
