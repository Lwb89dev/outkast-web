import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const manifest = JSON.parse(readFileSync("dist/.vite/manifest.json", "utf8"));
const entry = Object.keys(manifest).find((key) => manifest[key].isEntry);
assert.ok(entry, "Missing application entry in the Vite manifest");
const startup = new Set();
function visit(key) {
  const chunk = manifest[key];
  if (startup.has(chunk.file)) return;
  startup.add(chunk.file);
  for (const dependency of chunk.imports || []) visit(dependency);
}
visit(entry);
const size = (file) => readFileSync("dist/" + file).length;
const startupJs = [...startup].filter((file) => file.endsWith(".js"));
const report = {
  startupJsBytes: startupJs.reduce((sum, file) => sum + size(file), 0),
  startupJsGzipBytes: startupJs.reduce((sum, file) => sum + gzipSync(readFileSync("dist/" + file)).length, 0),
  logoBytes: size("logo.png"),
  latinFontBytes: size("fonts/geist-latin.woff2"),
  startupFiles: [...startup],
  deferredFiles: Object.values(manifest).filter((chunk) => chunk.isDynamicEntry).map((chunk) => chunk.file),
};
// Back to 480 kB (December 2026): the i18n source list (~35 kB) left the startup bundle, which more than pays for
// the audio and notification code added that month. e2e/loading.spec.js holds Home to the same figure.
assert.ok(report.startupJsBytes < 480_000, "Initial JavaScript exceeds 480 kB");
assert.ok(report.startupJsGzipBytes < 165_000, "Initial JavaScript exceeds 165 kB gzip");
assert.ok(report.logoBytes < 60_000, "Logo exceeds 60 kB");
assert.ok(report.latinFontBytes < 60_000, "Latin font exceeds 60 kB");
for (const name of ["social-pages", "remote-signer"])
  assert.ok(report.deferredFiles.some((file) => file.includes(name)), name + " must load on demand");

const worker = readFileSync("dist/sw.js", "utf8");
for (const file of readdirSync("dist/assets").filter((file) => /\.(js|css)$/.test(file)))
  assert.ok(worker.includes("/assets/" + file), "Offline shell is missing " + file);
for (const file of readdirSync("dist/fonts").filter((file) => file.endsWith(".woff2")))
  assert.ok(worker.includes("/fonts/" + file), "Offline shell is missing " + file);
mkdirSync("artifacts", { recursive: true });
writeFileSync("artifacts/performance-build.json", JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
