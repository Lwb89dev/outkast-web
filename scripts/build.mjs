import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
const build = spawnSync(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "build", "--manifest"],
  { stdio: "inherit" },
);
if (build.status !== 0) process.exit(build.status || 1);
let html = readFileSync("dist/index.html", "utf8");
// The one hash in style-src allows the constant <style> wavesurfer.js (the audio player) puts in its shadow root;
// tests/deploy-config.test.js recomputes it from the installed package, so an upgrade that changes it fails loudly.
const policy =
  "default-src 'self'; script-src 'self'; style-src 'self' 'sha256-x/KmdM/SGREoWmRNaCGscEMcg0v66RABBc4c26fxqKA='; img-src 'self' blob: https:; media-src 'self' https:; connect-src 'self' https: wss: ws://localhost:* ws://127.0.0.1:*; font-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'self'; worker-src 'self'; manifest-src 'self'";
html = html.replace(
  "<head>",
  '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">',
);
writeFileSync("dist/index.html", html);
const assets = [
  ...html.matchAll(/(?:src|href)="(\/assets\/[^"?]+\.(?:js|css))"/g),
].map((m) => m[1]);
const shell = [
  ...new Set([
    "/",
    "/index.html",
    "/logo.png",
    "/icon-192.png",
    "/icon-512.png",
    "/fonts/geist-latin.woff2",
    "/fonts/geist-latin-ext.woff2",
    "/fonts/geist-cyrillic.woff2",
    "/fonts/geist-cyrillic-ext.woff2",
    "/fonts/space-grotesk-latin.woff2",
    "/fonts/space-grotesk-latin-ext.woff2",
    "/grain.png",
    "/theme-init.js",
    "/manifest.webmanifest",
    ...assets,
    ...readdirSync("dist/assets")
      .filter((f) => /\.(js|css)$/.test(f))
      .map((f) => "/assets/" + f),
    ...readdirSync("dist/locales")
      .filter((f) => f.endsWith(".json"))
      .map((f) => "/locales/" + f),
  ]),
];
const hash = createHash("sha256").update(html);
const emojiFiles = readdirSync("dist/emoji/outkast").filter((f) => f.endsWith(".png")).map((f) => "/emoji/outkast/" + f);
for (const path of emojiFiles) hash.update(path).update(readFileSync("dist" + path));
for (const path of shell.filter((p) => p !== "/"))
  hash.update(path).update(readFileSync("dist" + path));
const revision = hash.digest("hex").slice(0, 16);
const worker = readFileSync("public/sw.js", "utf8")
  .replace("__REVISION__", revision)
  .replace("__EMOJI_FILES__", JSON.stringify(emojiFiles))
  .replace("__SHELL_FILES__", JSON.stringify(shell));
writeFileSync("dist/sw.js", worker);
