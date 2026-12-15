// Optional real Nginx integration check. No root, Docker daemon or public port.
// NGINX_BIN=/path/to/nginx NGINX_MIME=/path/to/mime.types node scripts/check-static-server.mjs
import {
  mkdtemp,
  readFile,
  writeFile,
  copyFile,
  rm,
  mkdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import { rootCertificates } from "node:tls";
import { chromium } from "@playwright/test";
const binary = process.env.NGINX_BIN || "nginx";
const mime = process.env.NGINX_MIME || "/etc/nginx/mime.types";
const prefix = await mkdtemp(join(tmpdir(), "outkast-static-"));
const port = 4188;
let server;
try {
  await mkdir(join(prefix, "logs"));
  const certificates = join(prefix, "ca-bundle.pem");
  await writeFile(certificates, rootCertificates.join("\n"));
  const config = (await readFile("deploy/nginx.conf", "utf8"))
    .replaceAll("__DIST__", resolve("dist"))
    .replaceAll("__PORT__", String(port))
    .replaceAll("__CA_BUNDLE__", certificates);
  await writeFile(join(prefix, "nginx.conf"), config);
  await copyFile(mime, join(prefix, "mime.types"));
  const checked = spawnSync(
    binary,
    ["-t", "-p", prefix + "/", "-c", "nginx.conf"],
    { encoding: "utf8" },
  );
  assert.equal(checked.status, 0, checked.stderr);
  server = spawn(
    binary,
    ["-p", prefix + "/", "-c", "nginx.conf", "-g", "daemon off;"],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let errors = "";
  server.stderr.on("data", (value) => {
    errors = (errors + value).slice(-4096);
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    if (server.exitCode !== null) throw new Error(errors);
    try {
      if ((await fetch(base)).ok) break;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const shell = await fetch(base);
  assert.equal(shell.status, 200);
  assert.match(
    shell.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
  assert.equal(shell.headers.get("referrer-policy"), "no-referrer");
  assert.equal(shell.headers.get("x-content-type-options"), "nosniff");
  const html = await shell.text();
  for (const path of [
    "/.env",
    "/src/app/main.js",
    "/package.json",
    "/assets/source.js.map",
    "/random",
    "/.git/config",
  ])
    assert.equal((await fetch(base + path)).status, 404, path);
  assert.equal((await fetch(base, { method: "POST", body: "x" })).status, 405);
  const emoji = await fetch(base + "/emoji/outkast/1f600.png");
  assert.equal(emoji.status, 200);
  assert.match(emoji.headers.get("content-type"), /image\/png/);
  assert.equal(emoji.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(emoji.headers.get("access-control-allow-origin"), "*");
  assert.equal(shell.headers.get("cross-origin-resource-policy"), "same-origin");
  const sw = await fetch(base + "/sw.js");
  assert.match(sw.headers.get("cache-control"), /no-cache/);
  // Every file the service worker precaches must be served, or its install (cache.addAll) fails as a whole.
  const swSource = await sw.text();
  for (const path of JSON.parse(swSource.match(/const SHELL=(\[.*?\]);/s)[1]))
    assert.equal((await fetch(base + path)).status, 200, "precached but not served: " + path);
  const asset = html.match(/src="(\/assets\/[^\"]+\.js)"/)[1];
  assert.equal((await fetch(base + asset)).status, 200);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: "it-IT" });
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.routeWebSocket(/^wss:/, (socket) => socket.close());
    await page.route(/^https:/, (route) => route.abort());
    await page.goto(base);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      const keys = await caches.keys();
      if (!keys.some((key) => key.startsWith("outkast-shell-")))
        throw new Error("Missing offline shell");
      const cache = await caches.open(
        keys.find((key) => key.startsWith("outkast-shell-")),
      );
      const urls = (await cache.keys()).map(
        (request) => new URL(request.url).pathname,
      );
      if (
        !urls.some((path) => path.endsWith(".woff2")) ||
        !urls.includes("/locales/en.json")
      )
        throw new Error("Incomplete offline shell");
    });
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser.close();
  }
  const statuses = await Promise.all(
    Array.from(
      { length: 170 },
      async () => (await fetch(base + "/logo.png")).status,
    ),
  );
  assert.ok(
    statuses.includes(429),
    "Flood must hit a request/connection budget",
  );
  assert.ok(statuses.includes(200), "Normal burst must be served");
  console.log(
    "Nginx: headers, static allowlist, methods, cache, real browser/PWA install and local flood limits passed.",
  );
} finally {
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await once(server, "exit");
  }
  await rm(prefix, { recursive: true, force: true });
}
