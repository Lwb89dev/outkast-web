import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

// deploy/nginx.conf is the allow-list of what the production origin serves. Everything the app needs to start,
// install as a PWA and work offline must be on it, and nothing else may be. This checks that statically against
// the real build output, so it runs everywhere `npm test` runs: no nginx binary needed. The real server is still
// exercised by scripts/check-static-server.mjs where nginx is installed.
assert.ok(existsSync("dist/index.html") && existsSync("dist/sw.js"), "Run `npm run build` first: this test reads dist/.");
const conf = readFileSync("deploy/nginx.conf", "utf8");
const html = readFileSync("dist/index.html", "utf8");
const worker = readFileSync("dist/sw.js", "utf8");

// The `location` blocks, with brace-matched bodies.
function locations(text) {
  const blocks = [];
  for (const m of text.matchAll(/location\s+(?:(=|~)\s+)?(\S+)\s*\{/g)) {
    let depth = 1,
      i = m.index + m[0].length;
    for (; i < text.length && depth; i++) depth += text[i] === "{" ? 1 : text[i] === "}" ? -1 : 0;
    blocks.push({ kind: m[1] || "prefix", pattern: m[2], body: text.slice(m.index + m[0].length, i - 1) });
  }
  return blocks;
}
const blocks = locations(conf);
// What nginx does for a request path: exact match first, then the first matching regex, then the `/` fallback.
function answer(path) {
  const exact = blocks.find((b) => b.kind === "=" && b.pattern === path);
  const found = exact || blocks.find((b) => b.kind === "~" && new RegExp(b.pattern).test(path));
  if (found) return /return\s+404/.test(found.body) ? 404 : 200;
  return 404;
}
const served = (path) => answer(path) === 200;
const walk = (dir) => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
const distFiles = walk("dist").map((file) => "/" + file.slice("dist/".length));

test("the allow-list serves everything index.html loads", () => {
  const referenced = [...html.matchAll(/(?:src|href)="(\/[^"?#]*)"/g)].map((m) => m[1]);
  assert.ok(referenced.includes("/theme-init.js"), "the early theme script is part of the shell");
  for (const path of new Set(referenced)) assert.ok(served(path), `${path} is loaded by index.html but would be a 404`);
});

test("the allow-list serves the whole offline shell: one 404 and the service worker never installs", () => {
  // `cache.addAll` rejects as a whole when any request fails, so a single missing file means no offline app.
  assert.match(worker, /cache\.addAll\(SHELL\)/);
  const shell = JSON.parse(worker.match(/const SHELL=(\[.*?\]);/s)[1]);
  assert.ok(shell.length > 20, "the precache list was found");
  for (const path of shell) assert.ok(served(path), `${path} is precached by the service worker but would be a 404`);
});

test("every shipped file is either served on purpose or deliberately private", () => {
  const privateFiles = new Set(["/.vite/manifest.json"]); // build bookkeeping, not for visitors
  for (const path of distFiles) {
    if (privateFiles.has(path)) assert.equal(answer(path), 404, `${path} must not be served`);
    else assert.ok(served(path), `${path} ships in dist but the allow-list would answer 404 (licence notices must travel with the files they cover)`);
  }
});

test("nothing outside the build output can be fetched", () => {
  for (const path of ["/.env", "/.git/config", "/package.json", "/src/app/main.js", "/assets/index.js.map", "/assets/../.env", "/random", "/fonts/", "/locales/", "/.vite/manifest.json"])
    assert.equal(answer(path), 404, path);
  assert.match(conf, /autoindex off/);
  assert.match(conf, /server_tokens off/);
  assert.match(conf, /map \$request_method \$read_only \{ default 0; GET 1; HEAD 1; \}/);
  assert.match(conf, /if \(\$read_only = 0\) \{ return 405; \}/);
});

test("the CSP header carries the same policy as the CSP in the page, plus frame-ancestors", () => {
  const directives = (policy) => policy.split(";").map((d) => d.trim()).filter(Boolean);
  const header = directives(conf.match(/add_header Content-Security-Policy "([^"]+)" always;/)[1]);
  const meta = directives(html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1]);
  for (const directive of meta) assert.ok(header.includes(directive), `the header lost: ${directive}`);
  assert.deepEqual(header.filter((d) => !meta.includes(d)), ["frame-ancestors 'none'"]);
  const policy = header.join("; ");
  // The privacy posture, spelled out so loosening it is a visible change.
  for (const required of ["default-src 'self'", "script-src 'self'", "object-src 'none'", "frame-src 'none'", "base-uri 'none'", "form-action 'self'"])
    assert.ok(header.includes(required), required);
  // style-src is 'self' plus exactly one hash: the constant shadow-root stylesheet of wavesurfer.js (audio player).
  const renderer = readFileSync("node_modules/wavesurfer.js/dist/renderer.js", "utf8");
  const styleStart = renderer.indexOf("<style${");
  const styleBody = renderer.slice(renderer.indexOf("}>", styleStart) + 2, renderer.indexOf("</style>", styleStart));
  const styleHash = "'sha256-" + createHash("sha256").update(styleBody).digest("base64") + "'";
  assert.ok(header.includes("style-src 'self' " + styleHash), "style-src must be 'self' plus the current wavesurfer.js style hash " + styleHash);
  // A `*` as a whole source would allow anything; the port wildcard in ws://localhost:* (local relays) is fine.
  assert.doesNotMatch(policy, /unsafe-|data:|(^|[\s;])\*($|[\s;])/, "no unsafe-inline, unsafe-eval, data: or bare wildcard");
});

test("security headers are set for every response, not lost to a location block", () => {
  for (const header of ["X-Content-Type-Options nosniff", "X-Frame-Options DENY", "Referrer-Policy no-referrer", "Cross-Origin-Opener-Policy same-origin"])
    assert.match(conf, new RegExp(`add_header ${header} always;`), header);
  assert.match(conf, /add_header Permissions-Policy "[^"]*camera=\(\)[^"]*" always;/);
  assert.match(conf, /add_header Content-Security-Policy "/);
  assert.match(conf, /add_header Cross-Origin-Resource-Policy \$resource_policy always;/);
  assert.match(conf, /map \$uri \$resource_policy \{\s*default same-origin;/);
  assert.match(conf, /map \$uri \$emoji_cors \{\s*default "";/);
  // nginx drops every inherited add_header in a block that has its own: none of the locations may add one.
  for (const block of blocks) assert.doesNotMatch(block.body, /add_header/, `${block.pattern} would discard the security headers`);
});

test("the service worker and the shell are never cached stale; hashed assets are cached long", () => {
  const body = (path) => blocks.find((b) => (b.kind === "=" && b.pattern === path))?.body || "";
  for (const path of ["/", "/index.html", "/sw.js", "/manifest.webmanifest", "/theme-init.js"])
    assert.match(body(path), /expires -1;/, `${path} must revalidate on every load so a new release reaches people`);
  const assets = blocks.find((b) => b.pattern.includes("assets"));
  assert.match(assets.body, /expires 30d;/);
  for (const file of distFiles.filter((f) => f.startsWith("/assets/"))) assert.ok(new RegExp(assets.pattern).test(file), `${file} must match the cached-assets rule`);
});
