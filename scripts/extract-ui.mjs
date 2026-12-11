import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { parse } from "@babel/parser";
import traverseModule from "@babel/traverse";
import { JSDOM } from "jsdom";
const traverse = traverseModule.default || traverseModule;
const dom = new JSDOM("");
const doc = dom.window.document;
const messages = new Set();
const normalize = (s) => s.replace(/\s+/g, " ").trim();
function add(value) {
  const s = normalize(value);
  if (!s || s.length > 1500 || !/[\p{L}]/u.test(s)) return;
  if (
    /^(?:https?:|wss?:|#[/\w]|\.[\w]|[a-z]+:|data-|aria-|outkast-|image\/|video\/|audio\/|application\/|input\[|button\[|\[|\/)/.test(
      s,
    )
  )
    return;
  if (/(?:=>|\\d|querySelector|\.js$|^--|^\{|\}\)$)/.test(s)) return;
  // Code-ish literals that are not UI copy: key names, CSS class lists, media queries, ISO/date templates.
  if (
    /^(?:Arrow\w+|End|Esc|Home|NFD|NOT|AND|OR|Ctrl K|ISO-639-1|T00:00:00Z|\(min-width.*|svg, .*|[a-z]+(?:-[a-z]+)* [a-z-]*-[a-z-]*(?: [a-z-]+)*|[a-z]+-[a-z]+(?: [a-z-]+)+|\{\d+\}(?: \{\d+\})+)$/.test(s) &&
    !["Home"].includes(s)
  )
    return;
  if (!/[\sàèéìòù…?!]/.test(s) && !/^[A-ZÀ-Ú]/.test(s)) return;
  if (
    /^(?:[.:#<?]|\(prefers|0 10px|AbortError|NotAllowedError|InvalidStateError|A$)/.test(
      s,
    )
  )
    return;
  if (
    /^__VAR\d+__$/.test(s) ||
    [
      "OUTKAST",
      "Nostr",
      "NWC",
      "NIP-05",
      "NIP-07",
      "NIP-42",
      "NIP-44",
      "NIP-46",
      "NIP-47",
      "NIP-51",
      "NIP-65",
      "NIP-72",
      "BOLT11",
      "THE SOCIAL OUTSIDERS",
      "STAY OUTSIDE THE BOX",
      "YOUR KEYS. YOUR VOICE.",
    ].includes(s)
  )
    return;
  messages.add(s.replace(/__VAR(\d+)__/g, "{$1}"));
}
function html(value) {
  const t = doc.createElement("template");
  t.innerHTML = value;
  const walk = doc.createTreeWalker(t.content, dom.window.NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) add(walk.currentNode.nodeValue);
  for (const el of t.content.querySelectorAll("*"))
    for (const attr of ["title", "placeholder", "aria-label", "alt"])
      if (el.hasAttribute(attr)) add(el.getAttribute(attr));
}
function collect(value) {
  if (/<\/?[a-z][^>]*>/i.test(value)) html(value);
  else add(value);
}
function visit(path) {
  for (const e of readdirSync(path, { withFileTypes: true })) {
    const p = path + "/" + e.name;
    if (e.isDirectory()) {
      if (e.name !== "i18n") visit(p);
    } else if (e.name.endsWith(".js") && e.name !== "pow-worker.js") {
      const ast = parse(readFileSync(p, "utf8"), { sourceType: "module" });
      traverse(ast, {
        StringLiteral({ node }) {
          collect(node.value);
        },
        TemplateLiteral({ node }) {
          collect(
            node.quasis
              .map(
                (q, i) =>
                  (q.value.cooked || "") +
                  (i < node.expressions.length ? `__VAR${i}__` : ""),
              )
              .join(""),
          );
        },
      });
    }
  }
}
visit("src");
// Frequent atomic labels are intentionally shared across all screens.
for (const v of [
  "Lingua",
  "Automatico",
  "Home",
  "Seguiti",
  "Follower",
  "Scopri",
  "Notifiche",
  "Messaggi",
  "Articoli",
  "Sondaggi",
  "Community",
  "Salvati",
  "Impostazioni",
  "Connetti",
  "Signer remoto",
  "Pubblica",
  "Mi piace",
  "Rispondi",
  "Salva",
  "Salvata",
  "Altro",
  "Chiudi",
  "Annulla",
  "Segui",
  "Non seguire più",
  "Blocca",
  "Sblocca",
  "Silenzia",
  "Riattiva",
  "Tendenze",
  "Amici di amici",
  "Per te",
  "Suoni",
  "Caricamento…",
  "Profilo in caricamento…",
  "Cerca",
  "Apri profilo",
])
  add(v);
const source = Object.fromEntries([...messages].sort().map((m) => [m, m]));
writeFileSync("public/locales/it.json", JSON.stringify(source, null, 2) + "\n");
writeFileSync(
  "src/i18n/source.json",
  JSON.stringify(Object.keys(source), null, 2) + "\n",
);
console.log(Object.keys(source).length + " UI messages extracted");
