import { icon } from "./icons.js";
export const destinations = [
  ["global", "home", "Home", "La tua finestra su Nostr"],
  ["following", "users", "Seguiti", "Le persone della tua rete"],
  ["discover", "discover", "Scopri", "Persone, idee e conversazioni"],
  [
    "notifications",
    "notifications",
    "Notifiche",
    "Le novità che ti riguardano",
  ],
  ["messages", "messages", "Messaggi", "Conversazioni private"],
  ["articles", "articles", "Articoli", "Prenditi il tempo di leggere"],
  ["communities", "users", "Community", "Trova la tua gente"],
  ["bookmarks", "bookmarks", "Salvati", "Da ritrovare quando vuoi"],
  ["me", "profile", "Il mio profilo", "Il tuo spazio nella rete"],
  ["nwc", "zap", "Lightning", "Collega il tuo wallet con NWC"],
  ["relays", "relays", "Relay", "Scegli le tue connessioni"],
  ["settings", "settings", "Impostazioni", "Un’esperienza tutta tua"],
];
const badge = {
  notifications: "notifications-badge",
  messages: "messages-badge",
  relays: "relay-auth-badge",
};
const nav = (d) =>
  `<button type="button" class="nav ${d[0] === "global" ? "active" : ""}" data-view="${d[0]}">${icon(d[1])}<span>${d[2]}</span>${badge[d[0]] ? `<b id="${badge[d[0]]}" class="nav-badge"></b>` : ""}</button>`;
const portal = (d) =>
  `<button type="button" class="orbit-destination" data-go="${d[0]}"><span class="destination-icon">${icon(d[1], 24)}</span><strong>${d[2]}</strong><small>${d[3]}</small></button>`;
export function renderShell() {
  return `<a class="skip-link" href="#content">Vai al contenuto</a><div class="layout">
  <aside class="sidebar" aria-label="Navigazione principale">
    <a class="brand" href="#global" data-go="global"><img src="/logo.png" alt=""><span>OUTKAST<small>THE SOCIAL OUTSIDERS</small></span></a>
    <div class="sidebar-scroll"><div class="navlabel">IL TUO SPAZIO</div><nav aria-label="La tua rete">${destinations.slice(0, 5).map(nav).join("")}</nav>
    <div class="navlabel">OLTRE IL FEED</div><nav aria-label="Esplora OUTKAST">${destinations.slice(5, 8).map(nav).join("")}</nav>
    <div class="navlabel">IL TUO ACCOUNT</div><nav aria-label="Account e preferenze">${destinations.slice(8).map(nav).join("")}</nav></div>
    <div class="sidebar-bottom"><button type="button" class="primary write-note" data-compose>${icon("pencil")}<span>Scrivi una nota</span></button><div class="sidebar-signature"><span class="sidebar-tagline"><span class="status-dot"></span>Su Nostr.<br>Alle tue condizioni.</span><button type="button" class="theme-toggle icon-button" aria-label="Attiva tema chiaro" title="Cambia tema">${icon("sun")}</button></div></div>
  </aside>
  <main id="main"><header class="app-header"><div class="page-heading"><a class="mobile-wordmark" href="#global" data-go="global"><img src="/logo.png" alt="">OUTKAST</a><span class="eyebrow" id="page-caption">IL TUO SPAZIO, LA TUA VOCE</span><h1 id="page-title">Home</h1></div><div class="header-actions"><button type="button" class="icon-button header-search" data-go="discover" aria-label="Cerca su Nostr" title="Cerca su Nostr">${icon("search")}</button><button type="button" class="outline" id="remote-login">${icon("key")}<span>Signer remoto</span></button><button type="button" class="primary" id="login">Connetti</button></div></header>
  <section class="intro" aria-label="Benvenuto su OUTKAST"><div class="intro-copy"><span class="eyebrow">STAY OUTSIDE THE BOX</span><h2>Il tuo mondo.<br><em>Le tue regole.</em></h2><p>Persone, idee e libertà.<br>Il tuo OUTKAST, anche sul web.</p><button type="button" class="intro-link" data-go="discover">${icon("discover")}Esplora Nostr</button></div><div class="intro-art" aria-hidden="true"><div class="orbit-ring ring-one"></div><div class="orbit-ring ring-two"></div><img src="/logo.png" alt=""><span class="art-label">YOUR KEYS. YOUR VOICE.</span></div></section>
  <div id="content" tabindex="-1" aria-label="Contenuto della pagina"></div></main>
  <aside class="right" aria-label="Orbit e stato della rete"><div class="right-sticky"><div class="rail-heading"><span class="eyebrow">IL TUO ORBIT</span>${icon("orbit")}</div><h2>Segui la tua curiosità.</h2><p class="rail-description">C’è un mondo oltre il feed.</p><div class="quick-grid">${destinations
    .filter((d) =>
      ["articles", "communities", "bookmarks"].includes(d[0]),
    )
    .map(portal)
    .join("")}</div>
  <section class="network panel"><div class="section-title">LA TUA RETE ${icon("relays", 18)}</div><div class="network-row"><span class="network-icon">${icon("relays")}</span><div><strong>Relay pubblici</strong><small id="relay-status">Connessione in corso…</small></div><b id="relay-count">···</b></div><button type="button" class="text-button" data-go="relays">Gestisci connessioni</button></section>
  <a class="android-card" href="https://github.com/Lwb89dev/outkast" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"><img src="/logo.png" alt=""><span><strong>Stessa anima. Ovunque.</strong><small>Scopri OUTKAST per Android</small></span>${icon("external", 18)}</a>
  <div class="rail-footer"><span>Libero. Aperto. OUTKAST.</span><button type="button" class="theme-toggle icon-button" aria-label="Attiva tema chiaro" title="Cambia tema">${icon("sun")}</button><small>Open source · Powered by Nostr</small></div></div></aside></div>
  <nav class="mobile-dock" aria-label="Navigazione mobile"><button type="button" data-go="global">${icon("home", 22)}<span>Home</span></button><button type="button" data-go="discover">${icon("search", 22)}<span>Scopri</span></button><button type="button" class="orbit-trigger" id="open-orbit" aria-haspopup="dialog">${icon("orbit", 26)}<span>Orbit</span></button><button type="button" data-go="notifications">${icon("notifications", 22)}<span>Notifiche</span><b data-badge="notifications-badge"></b></button><button type="button" data-go="messages">${icon("messages", 22)}<span>Messaggi</span><b data-badge="messages-badge"></b></button></nav>
  <dialog class="orbit-sheet" id="orbit-dialog" aria-labelledby="orbit-title"><div class="orbit-heading"><div><span class="eyebrow">TUTTO IL TUO OUTKAST</span><h2 id="orbit-title">Entra in Orbit.</h2></div><button type="button" class="icon-button" id="close-orbit" aria-label="Chiudi Orbit">${icon("close")}</button></div><button type="button" class="primary orbit-compose" data-compose>${icon("pencil")}Scrivi una nota</button><div class="orbit-grid">${destinations.map(portal).join("")}</div><div class="orbit-footer"><span>Le tue chiavi. La tua voce.</span><button type="button" class="theme-toggle" aria-label="Attiva tema chiaro">${icon("sun")}<span>Tema chiaro</span></button></div></dialog>
  <div id="mining-indicator" hidden><span id="mining-status" role="status">Proof of work in corso…</span><button type="button" id="cancel-mining">Annulla mining</button></div><div id="toast" role="status" aria-live="polite" aria-atomic="true"></div>`;
}

export function noteActions(note, { followed, saved, own }) {
  const button = (key, name, label, active = false) =>
    `<button type="button" data-${key}="${key === "follow" || key === "mute" ? note.pubkey : note.id}" title="${label}" ${["bookmark", "follow"].includes(key) ? `aria-pressed="${active}"` : ""}>${icon(name)}<span class="button-label">${label}</span></button>`;
  return `<div class="note-actions" aria-label="Azioni della nota">${button("reply", "messages", "Rispondi")}${button("like", "like", "Mi piace")}${button("zap", "zap", "Zap")}${button("repost", "repost", "Repost")}${button("bookmark", "bookmarks", saved ? "Salvata" : "Salva", saved)}<details class="note-more"><summary aria-label="Altre azioni della nota" title="Altre azioni">${icon("more")}<span>Altro</span></summary><div class="note-menu">${button("quote", "quote", "Cita nota")}${button("verify-zaps", "zap", "Verifica zap")}<small class="zap-privacy-hint">Contatta i provider Lightning: vedranno il tuo IP.</small>${button("thread", "messages", "Apri conversazione")}${button("follow", followed ? "following" : "follow", followed ? "Non seguire più" : "Segui autore", followed)}${button("mute", "mute", "Nascondi autore")}${own ? button("delete", "delete", "Richiedi eliminazione") : ""}</div></details></div>`;
}
