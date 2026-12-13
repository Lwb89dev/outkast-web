// Rebuild from the vendored official Unicode keyboard data, not a hand-picked subset.
import { readFileSync, writeFileSync } from "node:fs";
const source = readFileSync("notices/unicode/emoji-test.txt", "utf8");
const version = source.match(/^# Version: (.+)$/m)[1];
const definitions = [
  ["faces", "Facce", "😀"], ["people", "Persone e gesti", "👍"], ["hearts", "Cuori ed emozioni", "❤️"],
  ["nature", "Natura e animali", "🌿"], ["food", "Cibo e bevande", "🍕"], ["activity", "Attività", "🎮"],
  ["travel", "Viaggi e luoghi", "🚀"], ["objects", "Oggetti", "💡"], ["symbols", "Simboli", "🔣"], ["flags", "Bandiere", "🏴"],
];
const groups = definitions.map(([id, label, icon]) => ({ id, label, icon, items: [] }));
const mapped = { "People & Body": "people", "Animals & Nature": "nature", "Food & Drink": "food", "Activities": "activity", "Travel & Places": "travel", "Objects": "objects", "Symbols": "symbols", "Flags": "flags" };
const names = {}, faces = [];
let group, subgroup;
for (const line of source.split("\n")) {
  if (line.startsWith("# group: ")) group = line.slice(9);
  if (line.startsWith("# subgroup: ")) subgroup = line.slice(12);
  const match = /^([0-9A-F ]+)\s*; fully-qualified\s*# (\S+) E[\d.]+ (.+)$/.exec(line);
  if (!match) continue;
  const [, code, emoji, name] = match;
  const face = group === "Smileys & Emotion" && !["heart", "emotion"].includes(subgroup);
  const id = group === "Smileys & Emotion" ? face ? "faces" : "hearts" : mapped[group];
  groups.find((g) => g.id === id).items.push(emoji);
  names[emoji] = name;
  if (face) faces.push({ emoji, name, code: code.trim().toLowerCase().replace(/ +/g, "-") });
}
writeFileSync("src/ui/emoji-catalog.json", JSON.stringify({ version, groups, names }) + "\n");
writeFileSync("scripts/outkast-faces.json", JSON.stringify(faces, null, 2) + "\n");
console.log(`Unicode ${version}: ${Object.keys(names).length} emoji sequences; ${faces.length} faces.`);
