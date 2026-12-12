import { parentId } from "./thread.js";
import { isSensitive } from "../lib/sensitive.js";
import * as nip19 from "nostr-tools/nip19";
const OPERATORS = new Set(["from","to","mentions","since","until","since_time","until_time","since_id","max_id","id","filter","has","is","lang","url","source","min_faves","min_likes","min_retweets","min_reposts","min_replies","min_zaps","near","within","geocode","place","kind","list","order","context"]);
export const SEARCH_HELP = '"frase esatta" parola -esclusa (bitcoin OR nostr) from:nome to:nome @nome #hashtag since:2026-01-01 until:2026-12-31 filter:images -filter:replies filter:links filter:verified lang:it min_faves:5 min_retweets:2 min_replies:3 url:dominio source:client near:Roma geocode:41.90,12.49,10km';
function tokenize(query) {
  if (query.length > 2000) throw new Error("Ricerca troppo lunga.");
  const tokens = [];
  for (let i = 0; i < query.length;) {
    if (/\s/.test(query[i])) { i++; continue; }
    if ("()".includes(query[i])) { tokens.push({ value: query[i++] }); continue; }
    if (query[i] === "-") { tokens.push({ value: "NOT" }); i++; continue; }
    let value = "", quoted = query[i] === '"', inQuote = false;
    while (i < query.length) {
      const ch = query[i];
      if (ch === '"') { inQuote = !inQuote; i++; continue; }
      if (ch === "\\" && inQuote && query[i+1] === '"') { value += '"'; i += 2; continue; }
      if (!inQuote && (/\s/.test(ch) || "()".includes(ch))) break;
      value += ch; i++;
    }
    if (inQuote) throw new Error("Chiudi le virgolette della frase.");
    if (value) tokens.push({ value, quoted });
    if (tokens.length > 120) throw new Error("Troppi comandi nella ricerca.");
  }
  return tokens;
}
export function parseSearch(query) {
  const tokens = tokenize(String(query).trim()); let cursor = 0;
  const peek = (value) => tokens[cursor]?.value === value && !tokens[cursor]?.quoted;
  const atoms = [];
  function primary(depth) {
    if (depth > 8) throw new Error("Troppe parentesi annidate.");
    if (peek("NOT")) { cursor++; return { type:"not", child: primary(depth+1) }; }
    if (peek("(")) { cursor++; const node = or(depth+1); if (!peek(")")) throw new Error("Chiudi le parentesi della ricerca."); cursor++; return node; }
    const token = tokens[cursor++];
    if (!token || ["AND","OR",")"].includes(token.value) && !token.quoted) throw new Error("Espressione di ricerca incompleta.");
    let op = "text", value = token.value;
    const match = !token.quoted && /^([a-z_]+):(.*)$/i.exec(value);
    if (match && !/^https?:/.test(value)) {
      op = match[1].toLowerCase(); value = match[2];
      if (!OPERATORS.has(op)) throw new Error("Operatore di ricerca non supportato: " + op);
      if (!value) throw new Error("Manca il valore di " + op);
    } else if (!token.quoted && value.startsWith("#")) { op = "hashtag"; value = value.slice(1); }
    else if (!token.quoted && value.startsWith("@")) { op = "mentions"; value = value.slice(1); }
    const atom = { type:"atom", op, value }; atoms.push(atom); return atom;
  }
  function and(depth) {
    let left = primary(depth);
    while (cursor < tokens.length && !peek("OR") && !peek(")")) {
      if (peek("AND")) cursor++;
      left = { type:"and", left, right:primary(depth) };
    }
    return left;
  }
  function or(depth) { let left = and(depth); while (peek("OR")) { cursor++; left = { type:"or", left, right:and(depth) }; } return left; }
  const ast = tokens.length ? or(0) : null;
  if (cursor !== tokens.length) throw new Error("Parentesi o comando fuori posto.");
  return { ast, atoms };
}
const num = (value) => { if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error("Il comando richiede un numero intero positivo."); return Number(value); };
function date(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Usa date nel formato YYYY-MM-DD.");
  const time = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10) !== value) throw new Error("Data non valida.");
  return time / 1000;
}
function decodeId(value) {
  if (/^[a-f0-9]{64}$/.test(value)) return value;
  try { const decoded = nip19.decode(value.replace(/^nostr:/,"")); if (decoded.type === "note") return decoded.data; if (decoded.type === "nevent") return decoded.data.id; } catch {}
  throw new Error("Usa un ID di nota Nostr; gli ID numerici di X non esistono su Nostr.");
}
function geohash(value) {
  let lat = [-90,90], lon = [-180,180], even = true;
  for (const char of value.toLowerCase().slice(0,12)) {
    const n = "0123456789bcdefghjkmnpqrstuvwxyz".indexOf(char); if (n < 0) return null;
    for (let bit = 4; bit >= 0; bit--) { const range = even ? lon : lat, middle = (range[0]+range[1])/2; range[(n>>bit)&1 ? 0 : 1] = middle; even = !even; }
  }
  return [(lat[0]+lat[1])/2,(lon[0]+lon[1])/2];
}
const distance = (a,b) => { const r = Math.PI / 180, dLat=(b[0]-a[0])*r, dLon=(b[1]-a[1])*r; return 6371*2*Math.asin(Math.min(1,Math.sqrt(Math.sin(dLat/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin(dLon/2)**2))); };
export async function compileSearch(query, { kinds = [1], resolvePerson, getEvent = async () => null,
  getList = async () => { throw new Error("Lista non disponibile."); }, getProfile = () => ({}), counts = () => ({}),
  getParentEvent = () => null,
  verified = () => false, follows = () => new Set(), trusted = () => new Set(), now = () => Date.now()/1000,
} = {}) {
  const { ast, atoms } = parseSearch(query);
  if (atoms.filter((a) => ["from","to","mentions","list"].includes(a.op)).length > 16) throw new Error("Troppi account nella stessa ricerca.");
  for (const a of atoms) {
    if (["from","to","mentions"].includes(a.op)) a.resolved = await resolvePerson(a.value);
    if (["since","until"].includes(a.op)) a.resolved = date(a.value);
    if (["since_time","until_time","kind"].includes(a.op) || a.op.startsWith("min_")) a.resolved = num(a.value);
    if (["since_id","max_id","id"].includes(a.op)) { a.resolved = decodeId(a.value); if (a.op !== "id") { a.event = await getEvent(a.resolved); if (!a.event) throw new Error("La nota di riferimento non è disponibile sui relay scelti."); } }
    if (a.op === "list") a.resolved = new Set(await getList(a.value));
    if (a.op === "within" && !/^\d+(?:\.\d+)?(?:km|mi)$/.test(a.value)) throw new Error("Usa within:10km o within:10mi.");
    if (a.op === "geocode") {
      const match = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(\d+(?:\.\d+)?)(km|mi)$/.exec(a.value);
      if (!match || Math.abs(Number(match[1])) > 90 || Math.abs(Number(match[2])) > 180) throw new Error("Usa geocode:latitudine,longitudine,10km.");
      a.resolved = { point:[Number(match[1]),Number(match[2])], km:Number(match[3])*(match[4] === "mi" ? 1.609344 : 1) };
    }
    if (a.op === "near" && /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(a.value)) {
      const within = atoms.find((v) => v.op === "within")?.value || "15km";
      a.resolved = { point:a.value.split(",").map(Number), km:parseFloat(within)*(within.endsWith("mi") ? 1.609344 : 1) };
    }
    if (a.op === "within" && !atoms.some((v) => v.op === "near" && /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(v.value))) throw new Error("Per un raggio, usa near:latitudine,longitudine within:10km.");
    if (["filter","has","is"].includes(a.op) && !["images","image","videos","video","native_video","media","links","replies","reply","retweets","reposts","quote","quotes","verified","safe","nsfw","mentions","hashtags","follows","following","trusted","has_engagement","alt","polls","articles"].includes(a.value.toLowerCase())) throw new Error("Filtro non supportato: " + a.value);
    if (a.op === "lang" && !/^[a-z]{2,3}$/i.test(a.value)) throw new Error("Usa un codice lingua, per esempio lang:it.");
    if (a.op === "order" && !["latest","top"].includes(a.value)) throw new Error("Usa order:latest o order:top.");
    if (a.op === "context" && !["following","wot","global"].includes(a.value)) throw new Error("Usa context:following, context:wot o context:global.");
  }
  function match(a,e) {
    const value = a.value.toLowerCase(), text = e.content.toLowerCase(), tags = e.tags;
    const refs = (name) => tags.filter((t) => t[0] === name && typeof t[1] === "string").map((t) => t[1]);
    const media = tags.filter((t) => t[0] === "imeta").flat().join(" ") + " " + text;
    const c = counts(e.id);
    switch(a.op) {
      case "text": return (text + " " + tags.filter((t) => ["title","name","summary","description"].includes(t[0])).map((t) => t[1]).join(" ")).includes(value);
      case "hashtag": return refs("t").some((t) => t.toLowerCase() === value);
      case "from": return e.pubkey === a.resolved;
      case "to": {
        const parent = parentId(e);
        if (!parent) return false;
        const author = getParentEvent(parent)?.pubkey || tags.find((t) => t[0] === "e" && t[1] === parent)?.[4] || (refs("p").length === 1 ? refs("p")[0] : null);
        return author === a.resolved;
      }
      case "mentions": return refs("p").includes(a.resolved);
      case "id": return e.id === a.resolved;
      case "since": case "since_time": return e.created_at >= a.resolved;
      case "until": case "until_time": return e.created_at < a.resolved;
      case "since_id": return e.created_at > a.event.created_at || e.created_at === a.event.created_at && e.id > a.event.id;
      case "max_id": return e.created_at < a.event.created_at || e.created_at === a.event.created_at && e.id <= a.event.id;
      case "kind": return e.kind === a.resolved;
      case "lang": return tags.some((t) => ["lang","language"].includes(t[0]) && t[1] === value || t[0] === "l" && t[1] === value && t[2] === "ISO-639-1");
      case "url": return (text.match(/https?:\/\/[^\s<>]+/g) || []).some((url) => url.includes(value));
      case "source": return tags.some((t) => t[0] === "client" && t.slice(1).some((v) => v.toLowerCase().includes(value)));
      case "min_faves": case "min_likes": return (c.reactions || 0) >= a.resolved;
      case "min_retweets": case "min_reposts": return (c.reposts || 0) >= a.resolved;
      case "min_replies": return (c.replies || 0) >= a.resolved;
      case "min_zaps": return (c.zaps || 0) >= a.resolved;
      case "list": return a.resolved.has(e.pubkey);
      case "context": return value === "global" || (value === "following" ? follows() : trusted()).has(e.pubkey);
      case "near": case "geocode": {
        if (!a.resolved) return refs("location").some((v) => v.toLowerCase().includes(value)) || String(getProfile(e.pubkey)?.location || "").toLowerCase().includes(value);
        const point = refs("g").map(geohash).find(Boolean) || refs("location").map((v) => /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(v) ? v.split(",").map(Number) : null).find(Boolean);
        return !!point && distance(a.resolved.point, point) <= a.resolved.km;
      }
      case "place": return refs("location").some((v) => v.toLowerCase().includes(value));
      case "within": case "order": return true;
      case "filter": case "has": case "is":
        if (["images","image"].includes(value)) return /image\/|\.(png|jpe?g|gif|webp|avif)(?:\?|\s|$)/i.test(media);
        if (["videos","video","native_video"].includes(value)) return /video\/|\.(mp4|webm)(?:\?|\s|$)/i.test(media);
        if (value === "media") return /(?:image|video|audio)\/|\.(png|jpe?g|gif|webp|avif|mp4|webm|mp3|ogg)(?:\?|\s|$)/i.test(media);
        if (value === "links") return /https?:\/\//.test(text);
        if (["replies","reply"].includes(value)) return !!parentId(e);
        if (["retweets","reposts"].includes(value)) return e.kind === 6;
        if (["quote","quotes"].includes(value)) return refs("q").length > 0;
        if (value === "verified") return verified(e.pubkey, getProfile(e.pubkey));
        if (value === "safe") return !isSensitive(e);
        if (value === "nsfw") return isSensitive(e);
        if (value === "mentions") return refs("p").length > 0;
        if (value === "hashtags") return refs("t").length > 0;
        if (["follows","following"].includes(value)) return follows().has(e.pubkey);
        if (value === "trusted") return trusted().has(e.pubkey);
        if (value === "has_engagement") return (c.reactions||0)+(c.replies||0)+(c.reposts||0)>0;
        if (value === "alt") return tags.some((t) => t[0] === "alt" || t[0] === "imeta" && t.some((v) => v.startsWith("alt ")));
        if (value === "polls") return e.kind === 1068;
        if (value === "articles") return e.kind === 30023;
    }
    return false;
  }
  const evaluate = (node,e) => !node || (node.type === "and" ? evaluate(node.left,e) && evaluate(node.right,e) : node.type === "or" ? evaluate(node.left,e) || evaluate(node.right,e) : node.type === "not" ? !evaluate(node.child,e) : match(node,e));
  function branches(node) {
    if (!node) return [[]];
    if (node.type === "or") return [...branches(node.left), ...branches(node.right)];
    if (node.type === "and") { const result = branches(node.left).flatMap((a) => branches(node.right).map((b) => [...a,...b])); if (result.length > 16) throw new Error("Troppi rami OR nella ricerca."); return result; }
    return node.type === "not" ? [[]] : [[node]];
  }
  const parts = branches(ast);
  if (parts.length > 16) throw new Error("Troppi rami OR nella ricerca.");
  const filters = parts.map((part) => {
    const filter = { kinds:[...kinds] };
    for (const a of part) {
      if (a.op === "from") filter.authors = [a.resolved];
      if (["to","mentions"].includes(a.op)) filter["#p"] = [...new Set([...(filter["#p"]||[]),a.resolved])];
      if (a.op === "hashtag") filter["#t"] = [...new Set([...(filter["#t"]||[]),a.value.toLowerCase()])];
      if (["since","since_time"].includes(a.op)) filter.since = Math.max(filter.since||0,a.resolved);
      if (["until","until_time"].includes(a.op)) filter.until = Math.min(filter.until||Infinity,a.resolved-1);
      if (a.op === "kind") filter.kinds=[a.resolved];
      if (a.op === "id") filter.ids=[a.resolved];
      if (a.op === "text" && !filter.search) filter.search=a.value;
      if (["filter","has","is"].includes(a.op)) {
        if (["retweets","reposts"].includes(a.value)) filter.kinds=[6];
        if (a.value === "polls") filter.kinds=[1068];
        if (a.value === "articles") filter.kinds=[30023];
      }
    }
    return filter;
  });
  return { filters, matches: (event) => evaluate(ast,event), needsEngagement: atoms.some((a) => a.op.startsWith("min_") || a.value === "has_engagement"), order: atoms.find((a) => a.op === "order")?.value || "latest", limitedMetadata: atoms.some((a) => ["lang","near","place","geocode","source","list"].includes(a.op)) };
}
