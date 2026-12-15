import { icon } from "./icons.js";

// [id, icon, label, description]. Labels double as translation keys (src/i18n).
export const destinations = [
  ["global", "home", "Home", "La tua finestra su Nostr"],
  ["following", "users", "Seguiti", "Le persone della tua rete"],
  ["discover", "discover", "Scopri", "Persone, idee e conversazioni"],
  ["notifications", "notifications", "Notifiche", "Le novità che ti riguardano"],
  ["messages", "messages", "Messaggi", "Conversazioni private"],
  ["articles", "articles", "Articoli", "Prenditi il tempo di leggere"],
  ["communities", "users", "Community", "Trova la tua gente"],
  ["bookmarks", "bookmarks", "Salvati", "Da ritrovare quando vuoi"],
  ["me", "profile", "Il mio profilo", "Il tuo spazio nella rete"],
  ["nwc", "zap", "Lightning", "Collega il tuo wallet con NWC"],
  ["relays", "relays", "Relay", "Scegli le tue connessioni"],
  ["settings", "settings", "Impostazioni", "Un’esperienza tutta tua"],
];
const byId = Object.fromEntries(destinations.map((d) => [d[0], d]));
// Primary destinations live in the rail; the rest sit behind "Altro".
export const primaryViews = ["global", "following", "discover", "notifications", "messages", "bookmarks", "me"];
export const secondaryViews = ["articles", "communities", "nwc", "relays", "settings"];

const badge = {
  global: "home-badge",
  notifications: "notifications-badge",
  messages: "messages-badge",
  relays: "relay-auth-badge",
};
const nav = (id) => {
  const d = byId[id];
  return `<button type="button" class="nav ${id === "global" ? "active" : ""}" data-view="${id}" title="${d[2]}">${icon(d[1], 22)}<span class="nav-label">${d[2]}</span>${badge[id] ? `<b id="${badge[id]}" class="nav-badge"></b>` : ""}</button>`;
};
const portal = (d) =>
  `<button type="button" class="orbit-destination" data-go="${d[0]}"><span class="destination-icon">${icon(d[1], 22)}</span><strong>${d[2]}</strong><small>${d[3]}</small></button>`;

export function renderShell() {
  return `<a class="skip-link" href="#content">Vai al contenuto</a><div class="layout">
  <aside class="sidebar" aria-label="Navigazione principale">
    <div class="sidebar-head"><a class="brand" href="#global" data-go="global"><img src="/logo.png" alt=""><span class="brand-text"><b>OUTKAST</b><small>THE SOCIAL OUTSIDERS</small></span></a><button type="button" class="icon-button rail-toggle" aria-label="Comprimi navigazione" aria-expanded="true" title="Comprimi navigazione">${icon("panelClose", 20)}</button></div>
    <div class="sidebar-scroll"><nav class="rail-nav" aria-label="La tua rete">${primaryViews.map(nav).join("")}</nav>
    <details class="rail-more"><summary title="Altro">${icon("more", 22)}<span class="nav-label">Altro</span></summary><nav aria-label="Esplora OUTKAST">${secondaryViews.map(nav).join("")}</nav></details></div>
    <div class="sidebar-bottom"><button type="button" class="primary write-note" data-compose title="Scrivi una nota">${icon("plus", 20)}<span class="nav-label">Scrivi una nota</span></button><div class="account-row"><a class="account-chip" href="#/me" data-go="me" id="account-chip"><span class="account-avatar" id="account-avatar" aria-hidden="true"></span><span class="account-text"><strong id="account-name">Ospite</strong><small><i class="status-dot" id="account-dot"></i><span id="account-status">Non connesso</span></small></span></a><button type="button" class="theme-toggle icon-button" aria-label="Attiva tema chiaro" title="Cambia tema">${icon("sun")}</button></div></div>
  </aside>
  <main id="main"><header class="app-header"><div class="header-row"><button type="button" class="icon-button menu-trigger" id="open-orbit" aria-haspopup="dialog" aria-label="Orbit" title="Orbit"><img src="/logo.png" alt=""></button><button type="button" class="icon-button header-back" id="header-back" aria-label="Indietro" title="Indietro" hidden>${icon("back", 22)}</button><div class="page-heading"><span class="eyebrow" id="page-caption">IL TUO SPAZIO, LA TUA VOCE</span><h1 id="page-title">Home</h1></div><div class="header-actions"><button type="button" class="icon-button header-search" data-palette aria-label="Cerca su Nostr" title="Cerca su Nostr (Ctrl+K)">${icon("search")}</button><button type="button" class="outline" id="remote-login" aria-label="Signer remoto" title="Connetti con un signer remoto">${icon("key")}<span>Signer remoto</span></button><button type="button" class="primary" id="login">Connetti</button></div></div><div class="header-tabs" id="header-tabs"></div></header>
  <section class="intro" aria-label="Benvenuto su OUTKAST"><div class="intro-copy"><span class="eyebrow ember">STAY OUTSIDE THE BOX</span><h2>Il tuo mondo.<br><em>Le tue regole.</em></h2><p>Persone, idee e libertà.<br>Il tuo OUTKAST, anche sul web.</p><button type="button" class="intro-link" data-go="discover">${icon("discover")}Esplora Nostr</button></div><div class="intro-art" aria-hidden="true"><img src="/logo.png" alt=""></div></section>
  <div id="content" tabindex="-1" aria-label="Contenuto della pagina"></div></main>
  <aside class="right" aria-label="Orbit e stato della rete"><div class="orbit-panel"><div class="orbit-top"><span class="eyebrow orbit-eyebrow">IL TUO ORBIT</span><button type="button" class="icon-button orbit-hide" aria-label="Nascondi Orbit" title="Nascondi Orbit">${icon("close", 18)}</button></div><h2 class="orbit-title">Segui la tua curiosità.</h2><button type="button" class="orbit-search" data-palette>${icon("search", 18)}<span>Cerca su Nostr</span><kbd>Ctrl K</kbd></button>
  <div id="orbit-context" class="orbit-context"></div>
  <section class="orbit-network" aria-label="LA TUA RETE"><div class="orbit-section-title">LA TUA RETE</div><div class="network-row"><span class="status-dot" id="relay-dot"></span><div><strong id="relay-title">Relay pubblici</strong><small id="relay-status">Connessione in corso…</small></div><b id="relay-count">···</b></div><svg class="spark" id="relay-spark" viewBox="0 0 200 36" preserveAspectRatio="none" role="img" aria-label="Attività recente dai relay"><polyline points="" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg><button type="button" class="text-button" data-go="relays">Gestisci connessioni</button></section>
  <div class="orbit-foot"><span>Libero. Aperto. OUTKAST.</span><small>Open source · Powered by Nostr</small><a href="https://zapstore.dev/apps/com.librenostr.android" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Scopri OUTKAST per Android</a></div></div></aside></div>
  <button type="button" class="orbit-reopen" id="orbit-reopen" aria-label="Mostra Orbit" title="Mostra Orbit" hidden>${icon("orbit", 20)}</button>
  <nav class="mobile-dock" aria-label="Navigazione mobile"><button type="button" data-go="global">${icon("home", 22)}<span>Home</span><b data-badge="home-badge"></b></button><button type="button" data-go="discover">${icon("search", 22)}<span>Scopri</span></button><button type="button" class="dock-compose" data-compose aria-label="Scrivi una nota">${icon("plus", 26)}</button><button type="button" data-go="notifications">${icon("notifications", 22)}<span>Notifiche</span><b data-badge="notifications-badge"></b></button><button type="button" data-go="messages">${icon("messages", 22)}<span>Messaggi</span><b data-badge="messages-badge"></b></button></nav>
  <dialog class="orbit-sheet" id="orbit-dialog" aria-labelledby="orbit-title"><div class="orbit-heading"><div><span class="eyebrow ember">TUTTO IL TUO OUTKAST</span><h2 id="orbit-title">Entra in Orbit.</h2></div><button type="button" class="icon-button" id="close-orbit" aria-label="Chiudi Orbit">${icon("close")}</button></div><button type="button" class="primary orbit-compose" data-compose>${icon("pencil")}Scrivi una nota</button><div class="orbit-grid">${destinations.map(portal).join("")}</div><div class="orbit-footer"><span>Le tue chiavi. La tua voce.</span><button type="button" class="theme-toggle" aria-label="Attiva tema chiaro">${icon("sun")}<span>Tema chiaro</span></button></div></dialog>
  <div id="mining-indicator" hidden><span id="mining-status" role="status">Proof of work in corso…</span><button type="button" id="cancel-mining">Annulla mining</button></div><div id="toast" role="status" aria-live="polite" aria-atomic="true"></div>`;
}

// A compact interaction bar. Counters sit beside their icons; the text label stays
// available to assistive technology and as a tooltip. Success is only shown by the
// callers once an action is confirmed (see updateStatsNow).
export function noteActions(note, { saved }) {
  const button = (key, name, label, { active, count = true } = {}) =>
    `<button type="button" class="act act-${key}" data-${key}="${note.id}" title="${label}" ${key === "bookmark" ? `aria-pressed="${!!active}"` : key === "like" ? `data-react="${note.id}" aria-haspopup="dialog" aria-expanded="false"` : key === "repost" || key === "share" ? `aria-haspopup="menu" aria-expanded="false"` : ""}>${key === "like" ? `<span class="reaction-icon" aria-hidden="true">${icon(name, 18)}</span>` : icon(name, 18)}${count ? `<span class="count" data-count-for="${key}"></span>` : ""}<span class="button-label sr-only">${label}</span></button>`;
  return `<div class="note-actions" aria-label="Azioni della nota">${button("reply", "messages", "Rispondi")}${button("like", "like", "Scegli una reazione")}${button("zap", "zap", "Zap")}${button("repost", "repost", "Ripubblica o cita")}${button("bookmark", "bookmarks", saved ? "Salvata" : "Salva", { active: saved, count: false })}${button("share", "share", "Condividi", { count: false })}</div>`;
}

// The contextual menu sits in the note header. Native <details>: keyboard and
// screen readers work without script; on phones it presents as a bottom sheet.
export function noteMenu(note, { followed, own }) {
  const item = (key, name, label, active = false, value = note.id, cls = "") =>
    `<button type="button"${cls ? ` class="${cls}"` : ""} data-${key}="${value}" title="${label}" ${key === "follow" ? `aria-pressed="${active}"` : ""}>${icon(name)}<span class="button-label">${label}</span></button>`;
  return `<details class="note-more"><summary aria-label="Altre azioni della nota" title="Altre azioni">${icon("more", 20)}<span class="sr-only">Altro</span></summary><div class="note-menu">${item("thread", "messages", "Apri conversazione")}${item("quote", "quote", "Cita nota")}${item("copy-note", "copy", "Copia identificativo nota")}${item("verify-zaps", "zap", "Verifica zap")}<small class="zap-privacy-hint">Contatta i provider Lightning: vedranno il tuo IP.</small>${item("follow", followed ? "following" : "follow", followed ? "Non seguire più" : "Segui autore", followed, note.pubkey)}${item("mute", "mute", "Nascondi autore", false, note.pubkey)}${own ? item("delete", "delete", "Richiedi eliminazione") : ""}</div></details>`;
}
