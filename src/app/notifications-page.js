import { updateFeed } from "../ui/feed.js";
import { avatar } from "../ui/profile-card.js";
import { identityLabel } from "../ui/identity.js";
import { escapeHtml as esc } from "../lib/content.js";
import { getPreferences } from "../services/preferences.js";
import { profileName } from "../services/profiles.js";
import { timeMarkup } from "../ui/time.js";
import { icon } from "../ui/icons.js";
import { nip19 } from "nostr-tools";

const kinds = { mentions: [1], reactions: [7], reposts: [6], comments: [1111], approvals: [4550], zaps: [9735] };
const FILTERS = { all: "Tutte", mentions: "Menzioni", reactions: "Reazioni", reposts: "Repost", comments: "Commenti", approvals: "Approvazioni", zaps: "Zap verificati" };
// Type -> icon shown on the avatar corner. Never a color alone: the verb is also written out.
const BADGES = { 7: "like", 6: "repost", 1: "at", 1111: "messages", 4550: "check", 9735: "zap" };

// Notification previews are plain text: references become names, links shrink to their host.
export function plainPreview(text, getProfile) {
  return String(text || "")
    .replace(/(?:nostr:)?(npub1|nprofile1)[023456789acdefghjklmnpqrstuvwxyz]+/g, (match) => {
      try {
        const decoded = nip19.decode(match.replace(/^nostr:/, ""));
        const key = decoded.type === "npub" ? decoded.data : decoded.data.pubkey;
        return "@" + profileName(key, getProfile(key));
      } catch {
        return "@utente";
      }
    })
    .replace(/(?:nostr:)?(nevent1|note1|naddr1)[023456789acdefghjklmnpqrstuvwxyz]+/g, "↳ nota citata")
    .replace(/https?:\/\/\S+/g, (url) => {
      try {
        return new URL(url).hostname;
      } catch {
        return "link";
      }
    })
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 280);
}

export function createNotificationsPage({ container, getIdentity, getItems, getProfile,
  getTarget, getZap, getNote = () => null, isRead, markRead, onChange, onOpen, onProfile, more, onError,
}) {
  let filter = "all", unread = false, snapshot = null, frame = null;
  const verb = (e, zap, count) => {
    const others = count > 1 ? ` e altre ${count - 1} persone` : "";
    if (e.kind === 7) return { head: "ha reagito" + others, text: e.content && e.content !== "+" ? e.content : "" };
    if (e.kind === 6) return { head: "ha ripubblicato" + others, text: "" };
    if (e.kind === 4550) return { head: "ha approvato il tuo post in una community", text: "" };
    if (zap) return { head: "ti ha inviato " + (BigInt(zap.millisats) / 1000n).toLocaleString() + " sat", text: "" };
    if (e.kind === 1111) return { head: "ha commentato", text: plainPreview(e.content, getProfile) };
    // A kind-1 that points at one of our notes through an e tag is a reply, otherwise a plain mention.
    const reply = e.tags?.some((t) => t[0] === "e");
    return { head: reply ? "ti ha risposto" : "ti ha menzionato", text: plainPreview(e.content, getProfile) };
  };
  function draw() {
    frame = null;
    const root = container.querySelector("#notifications-view");
    if (!root) return;
    const all = getItems().filter((e) => (filter === "all" || kinds[filter]?.includes(e.kind)) && (!unread || !isRead(e.id)))
      .sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
    if (!snapshot?.length) snapshot = all.map((e) => e.id);
    const allowed = new Set(snapshot), pending = all.filter((e) => !allowed.has(e.id));
    // Arrivals wait behind a button: the list under the reader's eyes never reorders.
    const fresh = root.querySelector("#notification-new");
    fresh.hidden = !pending.length;
    const pendingLabel = `Mostra ${pending.length} nuove notifiche`;
    if (fresh.textContent !== pendingLabel) fresh.textContent = pendingLabel;
    const groups = new Map();
    for (const e of all.filter((e) => allowed.has(e.id))) {
      const target = getTarget(e);
      const key = getPreferences().groupNotifications && [6, 7, 9735].includes(e.kind) && target ? e.kind + ":" + target.id : e.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(e);
    }
    const rows = [...groups].map(([id, events]) => {
      const e = events[0], zap = getZap(e.id), person = zap?.sender || e.pubkey;
      const read = events.every((x) => isRead(x.id));
      const target = getTarget(e);
      const said = verb(e, zap, events.length);
      // For reactions/reposts/zaps, quote the note they refer to when we have it.
      const about = !said.text && target?.id ? getNote(target.id) : null;
      const quoted = about ? plainPreview(about.content, getProfile) : "";
      return {
        id,
        revision: JSON.stringify([events.map((x) => x.id), read, getProfile(person), said, quoted]),
        render: () => `<article class="note notification-item ${read ? "" : "unread"}" data-note-id="${esc(id)}" data-open-target="${target ? esc(e.id) : ""}">`
          + `<div class="note-rail notification-rail">${avatar(person, getProfile(person))}<span class="notification-badge badge-${e.kind}" aria-hidden="true">${icon(BADGES[zap ? 9735 : e.kind] || "bell", 12)}</span></div>`
          + `<div class="note-body"><div class="notification-person"><button type="button" class="profile-link" data-user-content data-who="${person}">${identityLabel(person, getProfile(person))}</button><span class="notification-verb">${esc(said.head)}</span>${timeMarkup(e.created_at)}</div>`
          + (said.text ? `<p class="notification-preview" data-user-content>${esc(said.text)}</p>` : "")
          + (quoted ? `<p class="notification-quoted" data-user-content>${esc(quoted)}</p>` : "")
          + `<div class="notification-actions">${target ? `<button type="button" class="text-button" data-open-notification="${e.id}">Apri</button>` : ""}<button type="button" class="text-button" data-read-notification="${esc(id)}">${read ? "Letta" : "Segna letta"}</button></div></div></article>`,
      };
    });
    const list = root.querySelector(".notification-list");
    updateFeed(list, rows.length ? rows : '<p class="empty">Nessuna notifica in questo filtro.</p>');
    list.querySelectorAll("[data-who]").forEach((b) => b.onclick = () => onProfile(b.dataset.who));
    list.querySelectorAll("[data-read-notification]").forEach((b) => b.onclick = () => { markRead(groups.get(b.dataset.readNotification)); onChange(); draw(); });
    const open = (eventId) => {
      const event = all.find((x) => x.id === eventId);
      if (!event) return;
      markRead([event]); onChange(); onOpen(getTarget(event));
    };
    list.querySelectorAll("[data-open-notification]").forEach((b) => b.onclick = () => open(b.dataset.openNotification));
    // The whole row opens its target, like every other note row, without stealing text selection.
    list.onclick = (event) => {
      const row = event.target.closest(".notification-item[data-open-target]");
      if (!row?.dataset.openTarget || event.target.closest("a,button,summary") || window.getSelection()?.toString()) return;
      open(row.dataset.openTarget);
    };
  }
  return {
    render() {
      if (!getIdentity()) { container.innerHTML = '<p class="empty">Connetti la tua identità.</p>'; return; }
      if (!container.querySelector("#notifications-view")) {
        snapshot = null;
        container.innerHTML = `<section id="notifications-view"><div class="notification-toolbar"><div class="feed-mode-tabs" id="notification-filter" role="group" aria-label="Tipo di notifica">${Object.entries(FILTERS).map(([key, label]) => `<button type="button" data-notification-filter="${key}" aria-pressed="${key === filter}">${label}</button>`).join("")}</div><div class="message-controls"><label><input id="notification-unread" type="checkbox" ${unread ? "checked" : ""}> Solo non lette</label><button type="button" id="notification-read-all">Segna tutte come lette</button></div></div><button type="button" id="notification-new" hidden></button><div class="notification-list" aria-live="polite"></div><div class="notification-more"><button type="button" id="notification-older">Carica precedenti</button></div></section>`;
        container.querySelector("#notification-filter").onclick = (e) => {
          const button = e.target.closest("[data-notification-filter]");
          if (!button) return;
          filter = button.dataset.notificationFilter;
          snapshot = null;
          container.querySelectorAll("[data-notification-filter]").forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
          draw();
        };
        container.querySelector("#notification-unread").onchange = (e) => { unread = e.target.checked; snapshot = null; draw(); };
        container.querySelector("#notification-read-all").onclick = () => { markRead(getItems()); onChange(); draw(); };
        container.querySelector("#notification-new").onclick = () => { snapshot = null; draw(); };
        container.querySelector("#notification-older").onclick = async (e) => {
          const button = e.currentTarget; button.disabled = true;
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
