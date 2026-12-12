// Brings every locale catalog in line with public/locales/it.json (the extracted UI source).
// Existing translations are kept. New keys use scripts/translation/en-additions.json (hand-written
// English); languages other than en/it receive that English text until the local machine-translation
// pipeline (scripts/translate-catalogs.py) is run, which only translates keys missing from a catalog.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
const dir = "public/locales/";
const source = JSON.parse(readFileSync(dir + "it.json", "utf8"));
const keys = Object.keys(source);
const additions = JSON.parse(readFileSync("scripts/translation/en-additions.json", "utf8"));
const missingEnglish = new Set();
let added = 0;
for (const file of readdirSync(dir)) {
  const language = file.replace(/\.json$/, "");
  if (language === "it" || language === "provenance" || !file.endsWith(".json")) continue;
  const old = JSON.parse(readFileSync(dir + file, "utf8"));
  const next = {};
  for (const key of keys) {
    if (typeof old[key] === "string" && old[key].trim()) next[key] = old[key];
    else {
      const english = additions[key];
      if (!english) missingEnglish.add(key);
      next[key] = english || key;
      added++;
    }
  }
  writeFileSync(dir + file, JSON.stringify(next, null, 2) + "\n");
}
console.log(`${added} entries added across locales`);
if (missingEnglish.size) console.log("No English for:\n" + [...missingEnglish].join("\n"));
