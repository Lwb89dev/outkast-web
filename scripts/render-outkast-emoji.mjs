// Export original SVG artwork to transparent PNG for clients that do not display SVG emoji.
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const faces = JSON.parse(readFileSync("src/ui/outkast-emoji.json", "utf8"));
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 128, height: 128 }, deviceScaleFactor: 2 });
  for (const face of faces) {
    await page.setContent(`<style>html,body{margin:0;width:128px;height:128px;background:transparent}svg{display:block}</style>` + readFileSync(`public/emoji/outkast/${face.code}.svg`, "utf8"));
    await page.screenshot({ path: "public" + face.path, omitBackground: true });
  }
  mkdirSync("artifacts", { recursive: true });
  const preview = `<html><meta charset="utf-8"><style>body{margin:0;padding:24px;background:#17191c;color:#f2f1ee;font:12px system-ui}h1{font-size:24px}main{display:grid;grid-template-columns:repeat(11,120px);gap:10px}figure{margin:0;min-height:144px;text-align:center;background:#24272b;border-radius:12px;padding:4px}img{width:112px;height:112px}figcaption{font-size:10px}</style><h1>OUTKAST · 132 espressioni</h1><main>${faces.map((f) => `<figure><img src="${pathToFileURL(resolve("public" + f.path)).href}"><figcaption>${f.emoji} ${f.name}</figcaption></figure>`).join("")}</main></html>`;
  writeFileSync("artifacts/outkast-emoji-preview.html", preview);
  await page.setViewportSize({ width: 1470, height: 1000 });
  await page.goto(pathToFileURL(resolve("artifacts/outkast-emoji-preview.html")).href);
  await page.screenshot({ path: "artifacts/outkast-emoji-preview.png", fullPage: true });
  console.log(`Exported ${faces.length} transparent 256px PNGs and artifacts/outkast-emoji-preview.png`);
} finally { await browser.close(); }
