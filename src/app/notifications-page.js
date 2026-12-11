import { updateFeed } from "../ui/feed.js";
import { avatar } from "../ui/profile-card.js";
import { identityLabel } from "../ui/identity.js";
import { escapeHtml as esc } from "../lib/content.js";
import { getPreferences } from "../services/preferences.js";
const kinds = { mentions: [1], reactions: [7], reposts: [6], comments: [1111], approvals: [4550], zaps: [9735] };
export function createNotificationsPage({ container, getIdentity, getItems, getProfile,
  getTarget, getZap, isRead, markRead, onChange, onOpen, onProfile, more, onError,
}) {
  let filter = "all", unread = false, snapshot = null, frame = null;
  function draw() {
    frame = null;
    const root = container.querySelector("#notifications-view");
    if (!root) return;
    const all = getItems().filter((e) => (filter === "all" || kinds[filter]?.includes(e.kind)) && (!unread || !isRead(e.id)))
      .sort((a,b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
    if (!snapshot?.length) snapshot = all.map((e) => e.id);
    const allowed = new Set(snapshot), pending = all.filter((e) => !allowed.has(e.id));
    const fresh = root.querySelector("#notification-new");
    fresh.hidden = !pending.length;
    const pendingLabel = `Mostra ${pending.length} nuove notifiche`;
    if (fresh.textContent !== pendingLabel) fresh.textContent = pendingLabel;
    const groups = new Map();
    for (const e of all.filter((e) => allowed.has(e.id))) {
      const target = getTarget(e);
      const key = getPreferences().groupNotifications && [6,7,9735].includes(e.kind) && target ? e.kind + ":" + target.id : e.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    const rows = [...groups].map(([id, events]) => {
      const e = events[0], zap = getZap(e.id), person = zap?.sender || e.pubkey;
      const label = e.kind === 7 ? "Ha reagito: " + e.content : e.kind === 6 ? "Ha ripubblicato una nota" : e.kind === 4550 ? "Post approvato in una community" : zap ? "Zap verificato: " + (BigInt(zap.millisats) / 1000n).toLocaleString() + " sat" : (e.kind === 1111 ? "Commento: " : "Menzione: ") + e.content;
      const read = events.every((e) => isRead(e.id));
      return { id, revision: JSON.stringify([events.map((e) => e.id), read, getProfile(person), label]), render: () => `<article class="note notification-item ${read ? "" : "unread"}" data-note-id="${esc(id)}">${avatar(person, getProfile(person))}<div class="note-body"><div class="notification-person"><button class="profile-link" data-who="${person}">${identityLabel(person, getProfile(person))}</button>${events.length > 1 ? `<span>e altre ${events.length - 1} notifiche</span>` : ""}<time>${esc(new Date(e.created_at * 1000).toLocaleDateString())}</time></div><p class="notification-preview" data-user-content>${esc(label)}</p><div class="message-controls">${getTarget(e) ? `<button data-open-notification="${e.id}">Apri contenuto</button>` : ""}<button data-read-notification="${esc(id)}">${read ? "Letta" : "Segna letta"}</button></div></div></article>` };
    });
    const list = root.querySelector(".notification-list");
    updateFeed(list, rows.length ? rows : '<p class="empty">Nessuna notifica in questo filtro.</p>');
    list.querySelectorAll("[data-who]").forEach((b) => b.onclick = () => onProfile(b.dataset.who));
    list.querySelectorAll("[data-read-notification]").forEach((b) => b.onclick = () => { markRead(groups.get(b.dataset.readNotification)); onChange(); draw(); });
    list.querySelectorAll("[data-open-notification]").forEach((b) => b.onclick = () => {
      const event = all.find((e) => e.id === b.dataset.openNotification);
      markRead([event]); onChange(); onOpen(getTarget(event));
    });
  }
  return {
    render() {
      if (!getIdentity()) { container.innerHTML = '<div class="feed-head"><h2>Notifiche</h2></div><p class="empty">Connetti la tua identità.</p>'; return; }
      if (!container.querySelector("#notifications-view")) {
        snapshot = null;
        container.innerHTML = `<section id="notifications-view"><div class="feed-head"><h2>Notifiche</h2></div><div class="message-controls"><label>Tipo<select id="notification-filter">${Object.entries({all:"Tutte",mentions:"Menzioni",reactions:"Reazioni",reposts:"Repost",comments:"Commenti",approvals:"Approvazioni",zaps:"Zap verificati"}).map(([key,label]) => `<option value="${key}" ${key===filter?"selected":""}>${label}</option>`).join("")}</select></label><label><input id="notification-unread" type="checkbox" ${unread?"checked":""}> Solo non lette</label><button id="notification-read-all">Segna tutte come lette</button><button id="notification-older">Carica precedenti</button></div><button id="notification-new" hidden></button><div class="notification-list" aria-live="polite"></div></section>`;
        container.querySelector("#notification-filter").onchange = (e) => { filter = e.target.value; snapshot = null; draw(); };
        container.querySelector("#notification-unread").onchange = (e) => { unread = e.target.checked; snapshot = null; draw(); };
        container.querySelector("#notification-read-all").onclick = () => { markRead(getItems()); onChange(); draw(); };
        container.querySelector("#notification-new").onclick = () => { snapshot = null; draw(); };
        container.querySelector("#notification-older").onclick = async (e) => {
          const button = e.target; button.disabled = true;
          try { await more(); snapshot = null; draw(); } catch (error) { onError(error.message); }
          finally { if (button.isConnected) button.disabled = false; }
        };
      }
      draw();
    },
    refresh() { if (container.querySelector("#notifications-view") && frame === null) frame = requestAnimationFrame(draw); },
    reset() { snapshot = null; },
  };
}
