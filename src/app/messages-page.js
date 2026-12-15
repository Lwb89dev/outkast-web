import { avatar } from "../ui/profile-card.js";
import { identityLabel } from "../ui/identity.js";
import { profileName } from "../services/profiles.js";
import { escapeHtml as esc, nostrHref } from "../lib/content.js";
import { icon } from "../ui/icons.js";
import { updateFeed } from "../ui/feed.js";
import { getLocale, translate } from "../i18n/index.js";
import { safeWebUrl } from "../lib/safe-url.js";
import { plainPreview } from "../lib/plain-preview.js";

// Message references open without prefetching public media from a private chat.
export const renderMessageText = (text) => String(text).split(/(https?:\/\/[^\s<>]+|nostr:(?:nevent|note)1[023456789acdefghjklmnpqrstuvwxyz]+)/g).map((part, i) => {
  if (i % 2 === 0) return esc(part);
  const internal = part.startsWith("nostr:") ? nostrHref(part) : null;
  if (internal) return `<a href="${esc(internal)}">${esc(translate("Apri nota condivisa"))}</a>`;
  const safe = safeWebUrl(part);
  return safe ? `<a href="${esc(safe)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${esc(part)}</a>` : esc(part);
}).join("");
export function createMessagesPage({ container, chats, getIdentity, getPeer, setPeer, getProfile,
  requestProfile, follows, resolvePerson, isBlocked, onBlock, message,
}) {
  let tab = "inbox", filter = "all", search = "", renderedPeer = null, loading = false, frame = null, account = null;
  let accepted = new Set(), hidden = new Set();
  // The page is built once per account and put back as it was on every later visit, so the conversations, their
  // avatars, the open chat and the scroll positions are not rebuilt (and the pictures not reloaded) each time.
  let shell = null;
  let connectionError = "";
  const scrolls = { "#messages-conversations": 0, "#messages-list": 0 };
  const drafts = new Map();
  const key = (name) => `outkast-chat-${name}:${getIdentity() || "guest"}`;
  function loadState() {
    if (account === getIdentity()) return;
    account = getIdentity(); drafts.clear(); renderedPeer = null; shell = null; connectionError = "";
    for (const [name, assign] of [["accepted", (value) => accepted = value], ["hidden", (value) => hidden = value]]) {
      try { assign(new Set(JSON.parse(localStorage.getItem(key(name)) || "[]").slice(-2000))); } catch { assign(new Set()); }
    }
  }
  function remember(name, values) { try { localStorage.setItem(key(name), JSON.stringify([...values].slice(-2000))); } catch {} }
  const isAccepted = (peer) => accepted.has(peer) || follows().has(peer) || [...chats.messages.values()].some((m) => m.pubkey === getIdentity() && chats.peerFor(m) === peer);
  function open(peer) {
    if (isBlocked(peer)) return message("Sblocca questa persona prima di inviare messaggi.");
    const previous = getPeer(), input = container.querySelector("#chat-text");
    if (previous && input) drafts.set(previous, input.value);
    setPeer(peer); hidden.delete(peer); remember("hidden", hidden);
    chats.markRead(peer); requestProfile(peer); draw();
    container.querySelector("#messages-app").dataset.pane = "conversation";
  }
  async function start(retry = false) {
    if (loading || (!retry && chats.active) || !getIdentity()) return;
    loading = true; status("Caricamento inbox cifrata…");
    connectionError = "";
    try { await chats.start(); status(""); } catch (error) { connectionError = error.message; status(connectionError); }
    finally { loading = false; refresh(); }
  }
  function status(text) {
    const node = container.querySelector("#messages-errors");
    if (node) node.textContent = text;
  }
  function newChat() {
    const dialog = container.querySelector("#new-chat-dialog");
    if (!getIdentity()) return message("Connetti la tua identità.");
    dialog.showModal(); dialog.querySelector("#chat-peer").value = ""; dialog.querySelector("#chat-peer").focus();
  }
  function draw() {
    frame = null;
    const app = container.querySelector("#messages-app");
    if (!app) return;
    loadState();
    if (!loading) status(connectionError || (chats.failed.size ? "Non è stato possibile decifrare alcuni messaggi. Riprova connessione." : ""));
    const peer = getPeer(), current = getIdentity();
    const conversations = chats.conversations().filter((c) => !isBlocked(c.peer) && !hidden.has(c.peer));
    app.querySelector("#inbox-read-all").disabled = !chats.conversations().some((c) => c.unread);
    const incoming = conversations.filter((c) => !isAccepted(c.peer)).length;
    app.querySelector('[data-chat-tab="requests"]').textContent = incoming ? `Richieste (${incoming})` : "Richieste";
    app.querySelectorAll("[data-chat-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.chatTab === tab)));
    const rows = conversations.filter((c) => (tab === "requests" ? !isAccepted(c.peer) : isAccepted(c.peer)) && (filter === "all" || c.unread) && (profileName(c.peer, getProfile(c.peer)) + " " + c.last.content).toLowerCase().includes(search.toLowerCase())).map((c) => {
      requestProfile(c.peer);
      return { id: c.peer, revision: JSON.stringify([peer === c.peer, c.last.id, c.unread, getProfile(c.peer)]), render: () => `<button type="button" class="conversation ${peer === c.peer ? "active" : ""}" data-note-id="${c.peer}" data-conversation="${c.peer}">${avatar(c.peer, getProfile(c.peer), { interactive: false })}<span class="conversation-copy"><strong>${identityLabel(c.peer, getProfile(c.peer))}</strong><span class="conversation-preview" data-user-content>${c.last.pubkey === current ? "Tu: " : ""}${esc(plainPreview(c.last.content, (key) => profileName(key, getProfile(key)), 160))}</span></span><span class="conversation-meta"><time>${esc(new Date(c.last.created_at * 1000).toLocaleDateString(getLocale(), { day: "numeric", month: "short" }))}</time>${c.unread ? `<b aria-label="Messaggi non letti">${c.unread}</b>` : ""}</span></button>` };
    });
    updateFeed(app.querySelector("#messages-conversations"), rows.length ? rows : '<p class="empty">Nessuna conversazione in questa inbox.</p>');
    app.querySelectorAll("[data-conversation]").forEach((b) => b.onclick = () => open(b.dataset.conversation));
    const stage = app.querySelector(".chat-stage"), header = app.querySelector("#chat-person"), form = app.querySelector("#chat-form"), empty = app.querySelector("#chat-empty");
    header.hidden = !peer; form.hidden = !peer; empty.hidden = !!peer;
    if (peer) {
      requestProfile(peer);
      const markup = `${avatar(peer, getProfile(peer))}<div>${identityLabel(peer, getProfile(peer))}<small>Messaggi cifrati NIP-17</small></div>`;
      if (header.dataset.markup !== markup) { header.dataset.markup = markup; header.innerHTML = markup; }
      const input = app.querySelector("#chat-text");
      if (renderedPeer !== peer) input.value = drafts.get(peer) || "";
      app.querySelector("#chat-request").hidden = isAccepted(peer);
      stage.setAttribute("aria-label", "Conversazione con " + profileName(peer, getProfile(peer)));
    }
    const list = app.querySelector("#messages-list"), bottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    const messages = peer ? [...chats.messages.values()].filter((m) => chats.peerFor(m) === peer).sort((a,b) => a.created_at - b.created_at || a.id.localeCompare(b.id)) : [];
    updateFeed(list, messages.map((m) => {
      const job = chats.outbox.get(m.id);
      return { id: m.id, revision: JSON.stringify([job?.status, job?.error]), render: () => `<article class="chat-message ${m.pubkey === current ? "outgoing" : "incoming"}" data-note-id="${m.id}"><p data-user-content>${renderMessageText(m.content)}</p><small>${esc(new Date(m.created_at * 1000).toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit" }))}${job ? " · " + esc({sending:"Invio…",sent:"Inviato",partial:"Copia personale non salvata",failed:"Invio fallito"}[job.status]) : ""}</small>${job && ["failed","partial"].includes(job.status) ? `<button type="button" data-retry-message="${m.id}">Riprova invio</button>` : ""}</article>` };
    }));
    if (renderedPeer !== peer || bottom) list.scrollTop = list.scrollHeight;
    renderedPeer = peer;
    app.querySelectorAll("[data-retry-message]").forEach((b) => b.onclick = async () => { try { await chats.retry(b.dataset.retryMessage); } catch (error) { message(error.message); } refresh(); });
  }
  function refresh() { if (frame === null && container.querySelector("#messages-app")) frame = requestAnimationFrame(draw); }
  return {
    reset() { drafts.clear(); accepted.clear(); hidden.clear(); account = null; renderedPeer = null; shell = null; connectionError = ""; },
    refresh,
    render() {
      loadState();
      if (!getIdentity()) { shell = null; container.innerHTML = '<div class="feed-head"><h2>Messaggi</h2></div><p class="empty">Connetti la tua identità per aprire la inbox NIP-17.</p>'; return; }
      if (shell) {
        container.replaceChildren(...shell);
        // A node that was out of the page lost its scroll offset.
        for (const [selector, top] of Object.entries(scrolls)) container.querySelector(selector).scrollTop = top;
        renderedPeer = getPeer();
        draw(); void start();
        return;
      }
      renderedPeer = null;
      container.innerHTML = `<section id="messages-app" class="chat-layout" data-pane="${getPeer() ? "conversation" : "list"}"><aside class="chat-sidebar"><div class="chat-list-heading"><h2>Chat</h2><label class="sr-only" for="chat-filter">Filtro conversazioni</label><select id="chat-filter"><option value="all">Tutte</option><option value="unread">Non lette</option></select><button type="button" class="icon-button" data-new-chat aria-label="Nuova chat">${icon("plus")}</button></div><div class="chat-tabs" role="tablist" aria-label="Inbox"><button type="button" role="tab" data-chat-tab="inbox">Inbox</button><button type="button" role="tab" data-chat-tab="requests">Richieste</button></div><label class="chat-search">${icon("search")}<input id="chat-search" type="search" placeholder="Cerca conversazioni" value="${esc(search)}"></label><div class="chat-read-controls"><button type="button" class="text-button" id="inbox-read-all">Segna tutti come letti</button></div><div id="messages-errors" role="status"></div><div id="messages-conversations"></div><details class="chat-tools"><summary>Gestisci inbox</summary><button type="button" id="inbox-older">Carica precedenti</button><button type="button" id="inbox-configure">Usa i primi 3 relay come inbox</button><button type="button" id="inbox-retry">Riprova connessione</button></details></aside><section class="chat-stage"><div class="chat-toolbar"><button type="button" id="chat-back" class="icon-button" aria-label="Torna alla inbox">${icon("back")}</button><div id="chat-person"></div><button type="button" id="chat-delete" aria-label="Nascondi conversazione">${icon("delete")}</button></div><div id="chat-empty" class="chat-empty">${icon("messages", 72)}<h3>Inizia una conversazione</h3><p>Scegli una chat o scrivi a qualcuno.</p><button type="button" class="primary" data-new-chat>Nuova chat</button></div><div id="chat-request" class="chat-request" hidden><p>Questa persona non è nei tuoi contatti.</p><button id="chat-accept" type="button">Accetta</button><button id="chat-block" type="button">Blocca</button></div><div id="messages-list" role="log" aria-live="polite"></div><form id="chat-form"><label class="sr-only" for="chat-text">Messaggio</label><textarea id="chat-text" required maxlength="10000" placeholder="Scrivi un messaggio" rows="2"></textarea><button type="submit" class="primary">${icon("send")}Invia</button></form></section></section><dialog id="new-chat-dialog"><h3>Nuova chat</h3><form id="new-chat-form" class="settings-form"><label>Persona<input id="chat-peer" required placeholder="Nome utente, NIP-05 o identità pubblica" autocomplete="off"></label><button id="chat-open">Apri conversazione</button></form><button type="button" id="new-chat-close">Chiudi</button></dialog>`;
      shell = [...container.children];
      for (const selector of Object.keys(scrolls)) container.querySelector(selector).addEventListener("scroll", (e) => { scrolls[selector] = e.target.scrollTop; }, { passive: true });
      container.querySelectorAll("[data-new-chat]").forEach((b) => b.onclick = newChat);
      container.querySelector("#new-chat-close").onclick = () => container.querySelector("#new-chat-dialog").close();
      container.querySelector("#new-chat-form").onsubmit = async (e) => { e.preventDefault(); try { const peer = await resolvePerson(container.querySelector("#chat-peer").value.trim()); open(peer); container.querySelector("#new-chat-dialog").close(); } catch(error) { message(error.message); } };
      container.querySelectorAll("[data-chat-tab]").forEach((b) => b.onclick = () => { tab = b.dataset.chatTab; draw(); });
      container.querySelector("#chat-filter").value = filter;
      container.querySelector("#chat-filter").onchange = (e) => { filter = e.target.value; draw(); };
      container.querySelector("#inbox-read-all").onclick = () => { chats.markAllRead(); draw(); };
      container.querySelector("#chat-search").oninput = (e) => { search = e.target.value; refresh(); };
      container.querySelector("#chat-text").oninput = (e) => { if (getPeer()) drafts.set(getPeer(), e.target.value); };
      container.querySelector("#chat-text").onkeydown = (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); container.querySelector("#chat-form").requestSubmit(); } };
      container.querySelector("#chat-form").onsubmit = async (e) => {
        e.preventDefault(); const peer = getPeer(), input = container.querySelector("#chat-text"), value = input.value;
        if (!peer || !value.trim()) return;
        const button = e.submitter || e.target.querySelector('button[type="submit"]'); button.disabled = true;
        try { await chats.send(peer, value); if (getPeer() === peer && input.value === value) input.value = ""; drafts.delete(peer); accepted.add(peer); remember("accepted", accepted); }
        catch(error) { message(error.message); } finally { button.disabled = false; refresh(); }
      };
      container.querySelector("#chat-back").onclick = () => { container.querySelector("#messages-app").dataset.pane = "list"; };
      container.querySelector("#chat-accept").onclick = () => { accepted.add(getPeer()); remember("accepted", accepted); tab = "inbox"; draw(); };
      container.querySelector("#chat-block").onclick = () => onBlock(getPeer());
      container.querySelector("#chat-delete").onclick = () => { if (!getPeer()) return; hidden.add(getPeer()); remember("hidden", hidden); setPeer(null); appToList(); draw(); };
      const appToList = () => container.querySelector("#messages-app").dataset.pane = "list";
      container.querySelector("#inbox-older").onclick = async () => { try { await chats.more(); } catch(error) { message(error.message); } refresh(); };
      container.querySelector("#inbox-configure").onclick = async () => { try { await chats.configure(); } catch(error) { status(error.message); } refresh(); };
      container.querySelector("#inbox-retry").onclick = () => start(true);
      draw(); void start();
    },
  };
}
