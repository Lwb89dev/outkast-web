// Deterministic visual fixtures for OUTKAST. Test-only: nothing here ships in dist/.
// Keys are derived from fixed seeds, time is frozen, media are synthetic PNGs generated
// locally, relays are an in-page mock and the signer is a local stub. No network is used.
import { createHash } from "node:crypto";
import { deflateSync, crc32 } from "node:zlib";
import { finalizeEvent, getPublicKey, nip19, nip44, nip59 } from "nostr-tools";

export const FIXED_NOW = Date.UTC(2026, 11, 11, 20, 0, 0); // 2026-12-11T20:00:00Z
const NOW = FIXED_NOW / 1000;
const min = 60;

const secret = (seed) =>
  new Uint8Array(createHash("sha256").update("outkast-visual:" + seed).digest());

// ---- synthetic PNGs ----------------------------------------------------------------
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body) >>> 0, 8 + data.length);
  return out;
}
export function png(width, height, pixel) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x / width, y / height);
      const o = y * (width * 3 + 1) + 1 + x * 3;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * Math.max(0, Math.min(1, t))));
function scene(hueA, hueB, seed) {
  return (u, v) => {
    const glow = Math.exp(-(((u - 0.7) ** 2) * 6 + ((v - 0.35) ** 2) * 9));
    const wave = 0.5 + 0.5 * Math.sin(u * 7 + seed + Math.sin(v * 5 + seed));
    const base = mix(hueA, hueB, v * 0.8 + wave * 0.2);
    return mix(base, [255, 150, 100], glow * 0.55);
  };
}
function portrait(tone) {
  return (u, v) => {
    const head = (u - 0.5) ** 2 + (v - 0.4) ** 2 < 0.035;
    const body = (u - 0.5) ** 2 / 0.16 + (v - 1.02) ** 2 / 0.2 < 1;
    const bg = mix(tone, [20, 22, 25], v * 0.5);
    return head || body ? mix(bg, [225, 215, 205], 0.55) : bg;
  };
}
const MEDIA = {
  "cover-a.png": () => png(960, 540, scene([30, 22, 20], [12, 14, 18], 1)),
  "cover-b.png": () => png(960, 600, scene([18, 28, 34], [10, 12, 16], 4)),
  "wide.png": () => png(960, 540, scene([40, 26, 20], [14, 12, 16], 2)),
  "tall.png": () => png(540, 720, scene([20, 24, 34], [10, 10, 14], 3)),
  "square-a.png": () => png(600, 600, scene([36, 20, 24], [12, 12, 14], 5)),
  "square-b.png": () => png(600, 600, scene([22, 30, 28], [10, 12, 14], 6)),
  "square-c.png": () => png(600, 600, scene([34, 28, 18], [12, 12, 12], 7)),
};
const TONES = { mallory: [120, 60, 60], nadia: [140, 82, 60], abh3po: [90, 120, 118], contra: [170, 92, 70], sourcenode: [88, 96, 150], sofia: [120, 80, 120], marco: [80, 110, 70], giulia: [150, 120, 70], pixelmonk: [70, 90, 110], ottavia: [150, 70, 90] };
const mediaBytes = new Map();
export function mediaFor(path) {
  const name = path.replace(/^\/+/, "");
  if (!mediaBytes.has(name)) {
    const avatar = name.match(/^avatar-(\w+)\.png$/);
    if (avatar && TONES[avatar[1]]) mediaBytes.set(name, png(128, 128, portrait(TONES[avatar[1]])));
    else if (MEDIA[name]) mediaBytes.set(name, MEDIA[name]());
    else return null;
  }
  return mediaBytes.get(name);
}

// ---- events --------------------------------------------------------------------------
export function buildFixture({ stress = false } = {}) {
  const keys = Object.fromEntries(
    Object.keys(TONES).map((name) => [name, secret(name)]),
  );
  const pub = Object.fromEntries(Object.entries(keys).map(([n, k]) => [n, getPublicKey(k)]));
  const events = [];
  const add = (who, kind, created_at, content, tags = []) => {
    const event = finalizeEvent({ kind, created_at, content, tags }, keys[who]);
    events.push(event);
    return event;
  };
  const m = (file) => "https://media.example/" + file;
  const profiles = {
    nadia: { display_name: "Nadia Vega", name: "nadia", about: "Costruisco strumenti per chi preferisce stare fuori dai radar. Relay, radio libere e caffè lungo.", website: "https://nadia.example", lud16: "nadia@wallet.example", nip05: "nadia@outkast.example", banner: m("cover-a.png") },
    abh3po: { display_name: "ABH3PO", name: "abh3po", about: "Agents, protocols, open markets." },
    contra: { display_name: "Contra", name: "contra", nip05: "contra@outkast.example", about: "Infrastructure, not apps.", banner: m("cover-b.png") },
    sourcenode: { display_name: "sourcenode", name: "sourcenode" },
    sofia: { display_name: "Sofia Marchetti", name: "sofia", nip05: "sofia@outkast.example", about: "Editor. Leggo più di quanto dovrei." },
    marco: { display_name: "Marco Ricci", name: "marco" },
    giulia: { display_name: "Giulia Serra", name: "giulia" },
    pixelmonk: { display_name: "pixelmonk", name: "pixelmonk", about: "Pellicola, luce, silenzio." },
    ottavia: { display_name: "ottavia.fm", name: "ottavia", about: "Radio libera dal 2019." },
  };
  for (const [who, profile] of Object.entries(profiles))
    add(who, 0, NOW - 3600, JSON.stringify({ ...profile, picture: m(`avatar-${who}.png`) }));
  for (const who of Object.keys(profiles))
    if (who !== "nadia")
      add("nadia", 3, NOW - 3000, "", Object.entries(pub).filter(([n]) => n !== "nadia").map(([, k]) => ["p", k]));
  // Following list for the other personas so the trust graph has substance.
  add("abh3po", 3, NOW - 3000, "", [["p", pub.nadia], ["p", pub.contra], ["p", pub.sourcenode]]);

  const quoted = add("sofia", 1, NOW - 95 * min, "Un buon sistema ti dice cosa non può fare. Un sistema onesto ti dice anche perché. #nostr");
  const n = {};
  n.abh3po = add("abh3po", 1, NOW - 2 * min, "Has anyone done a marketplace for compute protocol over Nostr yet?\nDecentralized agents are getting closer. #nostr #opensource");
  n.contra = add("contra", 1, NOW - 24 * min, "Infrastructure, not apps.\nThat's the breakpoint.\n\nnostr:" + nip19.neventEncode({ id: quoted.id, author: pub.sofia }), [["q", quoted.id]]);
  n.source = add("sourcenode", 1, NOW - 38 * min, "I wonder when The Scruples Standard will hit bookstores. #privacy");
  n.photo = add("pixelmonk", 1, NOW - 52 * min, "Luce di fine novembre sul molo. Nessun filtro, solo pazienza.\n" + m("wide.png"), [["imeta", "url " + m("wide.png"), "m image/png"]]);
  n.gallery = add("pixelmonk", 1, NOW - 71 * min, "Tre scatti dalla stessa serata. Quale vi parla di più?\n" + m("square-a.png") + "\n" + m("square-b.png") + "\n" + m("square-c.png"));
  n.long = add("sofia", 1, NOW - 110 * min, "Una riflessione lunga, perché certe cose non entrano in una riga.\n\nPer anni abbiamo accettato che l'identità online fosse qualcosa che ci viene concesso: un account, una password, un'azienda che decide se esistiamo o no. Nostr ribalta il rapporto — la chiave è tua, i relay sono semplici postini, e se uno smette di consegnare ne scegli un altro.\n\nIl punto non è la tecnologia. Il punto è smettere di chiedere il permesso. Una conversazione tra persone non dovrebbe aver bisogno di un intermediario che la monetizza, la modera a modo suo e un giorno la cancella.\n\nCi vorrà tempo, e molta cura nei dettagli: client che non sembrano pannelli amministrativi, strumenti che rispettano chi legge. Ma la direzione è chiara. #nostr #privacy");
  n.video = add("ottavia", 1, NOW - 150 * min, "Backstage della puntata di stasera. Audio a seguire.\nhttps://media.example/backstage.mp4", [["imeta", "url https://media.example/backstage.mp4", "m video/mp4"]]);
  n.audio = add("ottavia", 1, NOW - 170 * min, "Sigla nuova, registrata in una stanza senza porte.\nhttps://media.example/sigla.mp3", [["imeta", "url https://media.example/sigla.mp3", "m audio/mpeg"]]);
  n.warning = add("marco", 1, NOW - 200 * min, "Spoiler sull'ultimo capitolo, non leggete se non avete finito il libro.", [["content-warning", "spoiler"]]);
  n.quote = add("giulia", 1, NOW - 230 * min, "Concordo, ma aggiungo: serve anche che il default sia gentile.\nnostr:" + nip19.neventEncode({ id: quoted.id, author: pub.sofia }), [["q", quoted.id]]);
  n.deleted = add("marco", 1, NOW - 260 * min, "Questa nota verrà eliminata dall'autore.");
  add("marco", 5, NOW - 255 * min, "", [["e", n.deleted.id], ["k", "1"]]);
  n.poll = add("giulia", 1068, NOW - 300 * min, "Il vostro relay preferito per leggere?", [["option", "0", "Uno solo, di fiducia"], ["option", "1", "Quattro, bilanciati"], ["option", "2", "Il più veloce"], ["relay", "wss://relay.example"], ["endsAt", String(NOW + 86400)]]);
  n.mine = add("nadia", 1, NOW - 330 * min, "Test della sera: se leggi questo, il relay locale funziona. #nostr");

  // Conversation under the long note.
  const reply = (who, parent, text, at, root = n.long) =>
    add(who, 1, at, text, [["e", root.id, "", "root"], ["e", parent.id, "", "reply"], ["p", parent.pubkey]]);
  const r1 = reply("marco", n.long, "«La chiave è tua» è la frase che dovremmo stampare sulle magliette. Ottimo pezzo.", NOW - 100 * min);
  const r1a = reply("sofia", r1, "Grazie Marco! Sulle magliette ci penso seriamente.", NOW - 96 * min);
  const r1b = reply("contra", r1a, "Taglia L, arancione. Non è negoziabile.", NOW - 90 * min);
  reply("nadia", r1b, "Preordino anch'io.", NOW - 88 * min);
  const r2 = reply("giulia", n.long, "Solo un dubbio sui relay: chi paga l'infrastruttura quando smette di essere un hobby?", NOW - 99 * min);
  reply("sofia", r2, "Domanda giusta. La risposta onesta è: dipende da noi, e va costruita in pubblico.", NOW - 92 * min);
  reply("abh3po", n.long, "Sottoscrivo ogni riga.", NOW - 85 * min);
  reply("sourcenode", n.long, "Aggiungo che i client contano quanto il protocollo.", NOW - 80 * min);

  // Reactions / reposts so counters are real data.
  const react = (who, note, at) => add(who, 7, at, "+", [["e", note.id], ["p", note.pubkey]]);
  const repost = (who, note, at) => add(who, 6, at, JSON.stringify(note), [["e", note.id], ["p", note.pubkey]]);
  for (const who of ["contra", "sofia", "marco", "giulia", "sourcenode", "pixelmonk", "ottavia"]) react(who, n.abh3po, NOW - 60);
  for (const who of ["abh3po", "nadia", "marco"]) react(who, n.contra, NOW - 50);
  for (const who of ["abh3po", "contra", "sofia", "marco", "giulia"]) react(who, n.long, NOW - 40);
  repost("contra", n.long, NOW - 35);
  repost("abh3po", n.abh3po, NOW - 30);
  for (const who of ["nadia", "sofia", "contra"]) react(who, n.photo, NOW - 20);

  // Notifications for the signed-in persona: reactions, a reply, a repost and a mention.
  for (const [who, at] of [["sofia", 70], ["contra", 64], ["marco", 58], ["giulia", 41]]) react(who, n.mine, NOW - at * min);
  repost("giulia", n.mine, NOW - 33 * min);
  add("contra", 1, NOW - 27 * min, "Funziona anche da qui. Bel lavoro sul relay.", [["e", n.mine.id, "", "root"], ["e", n.mine.id, "", "reply"], ["p", pub.nadia]]);
  add("pixelmonk", 1, NOW - 12 * min, "nostr:" + nip19.npubEncode(pub.nadia) + " grazie per il consiglio sulla luce, l'ho provato ieri.", [["p", pub.nadia]]);

  add("nadia", 10050, NOW - 4000, "", [["relay", "wss://relay.damus.io"]]);
  // Private conversations (NIP-17 gift wraps) addressed to / copied for the signed-in persona.
  // Anchor nip59's randomized wrap timestamps to FIXED_NOW so the fixture stays valid on any calendar date.
  const realNow = Date.now;
  Date.now = () => FIXED_NOW;
  try {
    const dm = (from, to, text, at) => {
      // One rumor (p = the real recipient), wrapped for the recipient and, when we sent it, a copy for us.
      const rumor = nip59.createRumor({ kind: 14, created_at: at, tags: [["p", pub[to]]], content: text }, keys[from]);
      for (const target of new Set([pub[to], pub[from]]))
        if (target === pub.nadia) events.push(nip59.createWrap(nip59.createSeal(rumor, keys[from], target), target));
    };
    dm("marco", "nadia", "Ciao Nadia! Hai letto il pezzo di Sofia sulle chiavi?", NOW - 190 * min);
    dm("nadia", "marco", "Sì, bellissimo. La parte sui relay come postini è perfetta.", NOW - 186 * min);
    dm("marco", "nadia", "Domani ti passo la bozza della newsletter, mi dai un parere?", NOW - 22 * min);
    dm("giulia", "nadia", "Ti ho mandato le note della riunione. Dimmi se manca qualcosa 🙏", NOW - 9 * min);
    dm("ottavia", "nadia", "Ospite per la puntata di giovedì? Ti scrivo i dettagli appena li ho.", NOW - 4 * 3600);
  } finally {
    Date.now = realNow;
  }

  // Articles
  add("sofia", 30023, NOW - 5 * 3600, "# Un altro modo di stare in rete\n\nUna conversazione alla volta. Questo è il primo capitolo di un lungo ragionamento sulla qualità dell'attenzione.\n\n## Perché i client contano\n\nLa differenza tra un protocollo e un luogo la fa l'interfaccia.", [["d", "stare-in-rete"], ["title", "Un altro modo di stare in rete"], ["image", m("cover-a.png")], ["summary", "Perché i client contano quanto il protocollo, e come si progetta un luogo e non un pannello."], ["published_at", String(NOW - 5 * 3600)]]);
  add("contra", 30023, NOW - 9 * 3600, "# Relay: piccole cose, grandi conseguenze\n\nNote dal campo.", [["d", "relay-piccoli"], ["title", "Relay: piccole cose, grandi conseguenze"], ["summary", "Appunti operativi su chi gestisce un relay indipendente."]]);
  // Communities (NIP-72): cover, name, description, moderators.
  add("contra", 34550, NOW - 20 * 3600, "", [["d", "relay-gestori"], ["name", "Relay gestori"], ["description", "Chi tiene in piedi relay indipendenti: backup, costi, moderazione senza dittatori e qualche battuta sul lunedì mattina."], ["image", m("cover-b.png")], ["p", pub.contra, "", "moderator"]]);
  add("pixelmonk", 34550, NOW - 30 * 3600, "", [["d", "pellicola"], ["name", "Pellicola & luce"], ["description", "Fotografia analogica, scansioni e silenzio."], ["image", m("cover-a.png")], ["p", pub.pixelmonk, "", "moderator"]]);
  add("ottavia", 34550, NOW - 40 * 3600, "", [["d", "radio-libere"], ["name", "Radio libere"], ["p", pub.ottavia, "", "moderator"]]);
  if (stress) addStress({ add, pub, m, n });
  return { events, keys, pub, notes: n, quoted, nadiaKey: keys.nadia };
}

// ---- page bootstrap --------------------------------------------------------------------
// `extra(fixture)` returns more signed events for the mock relay (another app's lists, a newer profile…);
// `routes(route, url, fixture)` may answer an https request itself (a Lightning service) and return true.
export async function richClient(page, { port, login = true, theme, clock = true, stress = false, extra = null, routes = null, authorReplies = false } = {}) {
  const fixture = buildFixture({ stress });
  if (extra) fixture.events.push(...extra(fixture));
  if (clock) await page.clock.setFixedTime(new Date(FIXED_NOW));
  await page.route(/^https:\/\//, async (route) => {
    const url = new URL(route.request().url());
    if (routes && (await routes(route, url, fixture))) return;
    if (url.hostname === "media.example") {
      const body = mediaFor(url.pathname);
      if (body)
        return route.fulfill({ contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body });
    }
    // NIP-05 for the signed-in persona and a few others, so the verified badge has something to show.
    if (url.hostname === "outkast.example" && url.pathname === "/.well-known/nostr.json") {
      const names = { nadia: fixture.pub.nadia, contra: fixture.pub.contra, sofia: fixture.pub.sofia };
      return route.fulfill({ contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify({ names }) });
    }
    return route.abort();
  });
  await page.exposeFunction("__visualSign", (event) => finalizeEvent(event, fixture.nadiaKey));
  await page.exposeFunction("__visualNip44", (op, peer, text) => {
    const conversationKey = nip44.getConversationKey(fixture.nadiaKey, peer);
    return op === "encrypt" ? nip44.encrypt(text, conversationKey) : nip44.decrypt(text, conversationKey);
  });
  await page.addInitScript(
    ({ events, pubkey, theme, authorReplies }) => {
      try {
        localStorage.setItem("outkast-privacy:avatars", "true");
        if (theme) localStorage.setItem("outkast-ui-theme", theme);
        localStorage.setItem("outkast-outgoing-pow:" + pubkey, "0");
      } catch {}
      const store = new Map(events.map((e) => [e.id, e]));
      const matches = (filter, event) => {
        // Replies stay out of general timelines; a query for one author's notes (a profile) gets them, as on a real relay.
        if (event.kind === 1 && event.tags.some((t) => t[0] === "e") && !filter["#e"] && !filter["#p"] && !filter.ids && !(authorReplies && filter.authors)) return false;
        if (filter.kinds && !filter.kinds.includes(event.kind)) return false;
        if (filter.authors && !filter.authors.includes(event.pubkey)) return false;
        if (filter.ids && !filter.ids.includes(event.id)) return false;
        if (filter.until && event.created_at > filter.until) return false;
        if (filter.since && event.created_at < filter.since) return false;
        for (const key of Object.keys(filter).filter((k) => k.startsWith("#")))
          if (!event.tags.some((t) => t[0] === key.slice(1) && filter[key].includes(t[1]))) return false;
        return true;
      };
      const sockets = [];
      window.__visualPublished = [];
      window.__visualRequests = [];
      window.__visualDeliver = (batch) => {
        for (const event of batch) store.set(event.id, event);
        for (const socket of sockets)
          for (const [id, filters] of socket.subscriptions)
            for (const event of batch)
              if (filters.some((f) => matches(f, event)))
                socket.onmessage?.({ data: JSON.stringify(["EVENT", id, event]) });
      };
      class Socket {
        static OPEN = 1; static CONNECTING = 0; static CLOSED = 3;
        constructor(url) {
          this.url = url; this.subscriptions = new Map(); this.readyState = 0; sockets.push(this);
          queueMicrotask(() => { this.readyState = 1; this.onopen?.(); });
        }
        send(raw) {
          const [type, id, ...filters] = JSON.parse(raw);
          if (type === "REQ" || type === "COUNT") window.__visualRequests.push({ type, filters, url: this.url });
          if (type === "COUNT") queueMicrotask(() => {
            const authors = new Set([...store.values()].filter((e) => filters.some((f) => matches(f, e))).map((e) => e.pubkey));
            this.onmessage?.({ data: JSON.stringify(["COUNT", id, { count: authors.size }]) });
          });
          if (type === "CLOSE") this.subscriptions.delete(id);
          if (type === "REQ") {
            this.subscriptions.set(id, filters);
            const limit = Math.max(...filters.map((f) => f.limit ?? 500));
            queueMicrotask(() => {
              const hits = [...store.values()].filter((e) => filters.some((f) => matches(f, e))).sort((a, b) => b.created_at - a.created_at).slice(0, limit);
              for (const event of hits) this.onmessage?.({ data: JSON.stringify(["EVENT", id, event]) });
              this.onmessage?.({ data: JSON.stringify(["EOSE", id]) });
            });
          }
          if (type === "EVENT") {
            store.set(id.id, id); window.__visualPublished.push(id);
            queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(["OK", id.id, true, ""]) }));
          }
        }
        close() { this.subscriptions.clear(); this.readyState = 3; this.onclose?.({ code: 1000, reason: "", wasClean: true }); }
      }
      window.WebSocket = Socket;
      window.nostr = {
        getPublicKey: async () => pubkey,
        signEvent: (event) => window.__visualSign(event),
        nip44: { encrypt: (peer, text) => window.__visualNip44("encrypt", peer, text), decrypt: (peer, text) => window.__visualNip44("decrypt", peer, text) },
      };
    },
    { events: fixture.events, pubkey: fixture.pub.nadia, theme, authorReplies },
  );
  await page.goto("/");
  await page.waitForSelector(".note[data-note-id]");
  if (login) {
    await page.locator("#login").click();
    await page.waitForFunction(() => !document.querySelector(".intro") || document.querySelector(".intro").hidden);
  }
  await page.evaluate(() => document.fonts.ready);
  return fixture;
}

// Hostile and awkward content: used to prove that nothing executes, nothing overflows and nothing
// reaches a private address, whatever a stranger puts in a profile or a note.
function addStress({ add, pub, m, n }) {
  add("mallory", 0, NOW - 3600, JSON.stringify({
    display_name: '<img src=x onerror="window.__pwned=1">Nadia\u202E Vega\u200B \u2713 Verified',
    name: "a".repeat(100),
    nip05: "nadia@outkast.example",
    about: "<script>window.__pwned=2<\/script> **bold?** [x](javascript:alert(1)) nostr:" + nip19.npubEncode(pub.nadia) + " https://example.com/" + "p".repeat(400),
    website: "javascript:window.__pwned=3",
    banner: "http://169.254.169.254/latest/meta-data/cover.png",
    picture: "https://localhost/avatar.png",
    lud16: "<b>not-a-link</b>@example.com",
    "<b>campo</b>": "<script>window.__pwned=4<\/script>",
    birthday: "1999-12-31", location: "Roma \u202E(RTL)", pronouns: "they/them",
  }));
  const T = NOW - 15 * 60;
  const cases = [
    "A".repeat(600),
    "https://example.com/" + "a".repeat(900),
    '<script>window.__pwned=5</script> <img src=x onerror="window.__pwned=6"> &lt;b&gt; **markdown** [click](javascript:alert(1)) <a href="javascript:alert(1)">x</a>',
    "http://media.example/plain.png https://localhost/a.png https://192.168.1.10/b.png data:image/png;base64,AAAA javascript:alert(1) https://169.254.169.254/c.png",
    "مرحبا بالعالم، هذا اختبار للنص من اليمين إلى اليسار #nostr",
    "これは日本語のテストです。長い文章でも折り返されるはずです。改行なしで続けてみます。",
    "🔥🔥🔥",
    "Hashtag lunghi: #" + "x".repeat(40) + " " + Array.from({ length: 30 }, (_, i) => "#tag" + i).join(" "),
    "Foto delicata\n" + m("square-a.png"),
    "Riferimenti rotti nostr:" + nip19.neventEncode({ id: "b".repeat(64) }) + " nostr:" + nip19.npubEncode(getPublicKey(secret("nobody"))) + " nostr:npub1qqqqqqqqqqqqqqqqqqqq",
  ];
  cases.forEach((text, i) => add("mallory", 1, T - i * 30, text, text.startsWith("Foto") ? [["content-warning", "nsfw"], ["imeta", "url " + m("square-a.png"), "m image/png"]] : []));
  add("mallory", 1, T - 400, ["a", "b", "c", "d", "e", "f", "g", "h", "i"].map((x) => m("square-" + "abc"[x.charCodeAt(0) % 3] + ".png")).join("\n") + "\nNove immagini in una nota");
  add("mallory", 1, T - 420, "Con #nsfw esplicito e immagine\n" + m("tall.png"), [["t", "nsfw"]]);
  // Deep chain: tests thread depth limits and guide lines.
  const root = add("mallory", 1, T - 600, "Radice di una catena molto profonda.");
  let parent = root;
  for (let i = 1; i <= 8; i++)
    parent = add(i % 2 ? "sofia" : "marco", 1, T - 600 + i * 20, `Livello ${i}: ${"risposta ".repeat(i % 3 + 1)}`, [["e", root.id, "", "root"], ["e", parent.id, "", "reply"], ["p", parent.pubkey]]);
  n.stressRoot = root;
  add("mallory", 1068, T - 700, "Sondaggio con opzioni ostili", Array.from({ length: 12 }, (_, i) => ["option", String(i), i % 2 ? "Opzione " + "lunghissima ".repeat(12) : "<b>HTML</b> opzione"]));
}
