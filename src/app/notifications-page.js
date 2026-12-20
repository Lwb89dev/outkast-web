import { updateFeed } from "../ui/feed.js";
import { avatar } from "../ui/profile-card.js";
import { identityLabel } from "../ui/identity.js";
import { escapeHtml as esc, renderText, renderCustomEmoji } from "../lib/content.js";
import { getPreferences, preferencesRevision } from "../services/preferences.js";
import { emojiOfReaction } from "../services/custom-emoji.js";
import { privacyEnabled, privacyRevision } from "../services/privacy.js";
import { timeMarkup } from "../ui/time.js";
import { icon } from "../ui/icons.js";

const kinds = { mentions: [1], reactions: [7], reposts: [6], comments: [1111], approvals: [4550], zaps: [9735] };
const FILTERS = { all: "Tutte", mentions: "Menzioni", reactions: "Reazioni", reposts: "Repost", comments: "Commenti", approvals: "Approvazioni", zaps: "Zap" };
// Type -> icon shown on the rail. Never a color alone: the verb is also written out.
const BADGES = { 7: "like", 6: "repost", 1: "at", 1111: "messages", 4550: "check", 9735: "zap" };
const GROUPED_KINDS = new Set([6, 7, 4550, 9735]);
const MAX_GROUP_AVATARS = 6;
// Rows mounted at a time. Every kind brings its own page of history, so the list easily holds over a thousand
// groups: rendering them all made each redraw (one per arriving profile or note) lock the page for seconds.
const PAGE_ROWS = 60;

function reactionSummary(events) {
  const counts = new Map();
  for (const ev of events) {
    const emoji = emojiOfReaction(ev);
    const label = !ev.content || ev.content === "+" ? "❤️" : ev.content.slice(0, 64);
    const key = emoji ? `custom:${emoji.shortcode}:${emoji.url}` : `text:${label}`;
    const entry = counts.get(key) || { key, label, emoji, count: 0 };
    entry.count++;
    counts.set(key, entry);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}

export function groupNotificationEvents(events, { enabled = true, getTarget, getZap = () => null } = {}) {
  const map = new Map();
  for (const e of events) {
    const target = getTarget(e);
    const zap = getZap(e.id);
    // Zaps the recipient's provider has not confirmed are a claim: never summed together with confirmed ones.
    const unverified = e.kind === 9735 && !!zap && zap.verified === false;
    const suffix = unverified ? ":unverified" : "";
    const key = enabled && GROUPED_KINDS.has(e.kind)
      ? target
        ? `${e.kind}:${target.id}${suffix}`
        : e.kind === 9735
          ? "9735:profile" + suffix
          : e.id
      : e.id;
    let group = map.get(key);
    if (!group) {
      group = { id: key, kind: e.kind, target, unverified, events: [], actors: [], actorSet: new Set(), totalMillisats: 0n, zapSeen: new Set(), zapComments: [] };
      map.set(key, group);
    }
    group.events.push(e);
    const actor = zap?.sender || e.pubkey;
    if (actor && !group.actorSet.has(actor)) {
      group.actorSet.add(actor);
      group.actors.push(actor);
    }
    if (zap) {
      const zapKey = zap.paymentHash || e.id;
      if (!group.zapSeen.has(zapKey)) {
        group.zapSeen.add(zapKey);
        group.totalMillisats += BigInt(zap.millisats || 0);
      }
      const comment = String(zap.comment || "").trim();
      if (comment && group.zapComments.length < 3) group.zapComments.push({ actor, comment, event: e });
    }
  }
  return [...map.values()].map((group) => ({
    id: group.id,
    kind: group.kind,
    target: group.target,
    unverified: group.unverified,
    latest: group.events[0],
    events: group.events,
    actors: group.actors,
    totalMillisats: group.totalMillisats,
    zapComments: group.zapComments,
    reactions: group.kind === 7 ? reactionSummary(group.events) : [],
  }));
}

export function createNotificationsPage({ container, getIdentity, getItems, getProfile,
  getTarget, getZap, getNote = () => null, requestNote = () => {}, isRead, markRead, onChange, onOpen, onProfile, more, onError,
  getHorizon = () => 0, isSettled = () => true,
}) {
  let filter = "all", unread = false, snapshot = null, frame = null, limit = PAGE_ROWS, hiddenRows = 0, nearEnd = null;
  // A new list starts from its top page again.
  const restart = () => { snapshot = null; limit = PAGE_ROWS; };

  const verbFor = (group) => {
    const e = group.latest;
    const plural = group.actors.length > 1;
    if (group.kind === 7) return { head: plural ? "hanno reagito" : "ha reagito", text: !plural && e.content && e.content !== "+" ? e.content : "", emoji: !plural ? emojiOfReaction(e) : null };
    if (group.kind === 6) return { head: plural ? "hanno ripubblicato" : "ha ripubblicato", text: "" };
    if (group.kind === 4550) return { head: plural ? "hanno approvato il tuo post in una community" : "ha approvato il tuo post in una community", text: "" };
    if (group.kind === 9735) {
      const sats = (group.totalMillisats / 1000n).toLocaleString("it-IT");
      // Without the provider check anyone could sign this receipt: say so instead of presenting it as paid.
      if (group.unverified) return { head: (plural ? "ti hanno inviato " : "ti ha inviato ") + sats + " sat (non verificati)", sats, text: "" };
      return { head: (plural ? "ti hanno inviato " : "ti ha inviato ") + sats + " sat", sats, text: "" };
    }
    if (group.kind === 1111) return { head: "ha commentato", text: e.content };
    // A kind-1 that points at a note through an e tag is a reply (a "mention"-marked e tag is an old-style quote);
    // a `q` tag on one of our notes is a quote; anything else is a plain mention.
    const reply = e.tags?.some((t) => t[0] === "e" && t[3] !== "mention");
    const me = getIdentity();
    const quotesMe = e.tags?.some(
      (t) =>
        (t[0] === "q" || (t[0] === "e" && t[3] === "mention")) &&
        ((t[0] === "q" && t[3] === me) || getNote(t[1])?.pubkey === me),
    );
    return { head: reply ? "ti ha risposto" : quotesMe ? "ha citato la tua nota" : "ti ha menzionato", text: e.content };
  };

  const renderActors = (actors, verbHead) => {
    const personButton = (key) => `<button type="button" class="profile-link" data-user-content data-who="${esc(key)}">${identityLabel(key, getProfile(key))}</button>`;
    if (actors.length <= 1) {
      const key = actors[0];
      return `${personButton(key)}<span class="notification-verb">${esc(verbHead)}</span>`;
    }
    if (actors.length === 2) {
      return `${personButton(actors[0])}<span class="notification-sep">e</span>${personButton(actors[1])}<span class="notification-verb">${esc(verbHead)}</span>`;
    }
    const rest = actors.length - 2;
    const extra = rest === 1 ? "e un’altra persona" : `e altre ${rest} persone`;
    return `${personButton(actors[0])}<span class="notification-sep">,</span>${personButton(actors[1])}<span class="notification-verb">${esc(`${extra} ${verbHead}`)}</span>`;
  };

  const renderReactionChips = (reactions) =>
    `<div class="notification-reactions">${reactions.map((item) => {
      const symbol = item.emoji && privacyEnabled("media")
        ? renderCustomEmoji(item.emoji, item.label)
        : `<span class="notification-reaction-symbol">${esc(item.label)}</span>`;
      return `<span class="notification-reaction-chip">${symbol}${item.count > 1 ? `<b>${item.count}</b>` : ""}</span>`;
    }).join("")}</div>`;

  function draw() {
    frame = null;
    const root = container.querySelector("#notifications-view");
    if (!root) return;
    // Older events are hidden until every kind in view reaches that far back: no holes, and "load older" only appends.
    const horizon = getHorizon(filter === "all" ? null : kinds[filter]);
    const all = getItems().filter((e) => e.created_at >= horizon && (filter === "all" || kinds[filter]?.includes(e.kind)) && (!unread || !isRead(e.id)))
      .sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
    // While the history is still arriving it is not "new": keep following it instead of piling it behind the button.
    if (!snapshot?.ids.size || !isSettled()) snapshot = { ids: new Set(all.map((e) => e.id)), newest: all[0]?.created_at ?? -Infinity };
    // Only what is newer than the top of the list waits behind the button. History a slow relay delivers late is no
    // news: it takes its place in time (scroll anchoring keeps the rows being read in place).
    const shown = (e) => snapshot.ids.has(e.id) || e.created_at <= snapshot.newest;
    const pending = all.filter((e) => !shown(e));
    const fresh = root.querySelector("#notification-new");
    const hide = !pending.length;
    if (fresh.hidden !== hide) fresh.hidden = hide;
    if (!hide) {
      const pendingLabel = `Mostra ${pending.length} nuove notifiche`;
      if (fresh.textContent !== pendingLabel) fresh.textContent = pendingLabel;
    }
    const grouped = groupNotificationEvents(
      all.filter(shown),
      { enabled: getPreferences().groupNotifications, getTarget, getZap },
    );
    const groupMap = new Map(grouped.map((g) => [g.id, g]));
    hiddenRows = Math.max(0, grouped.length - limit);
    const older = root.querySelector("#notification-older");
    const olderLabel = hiddenRows ? "Mostra altre" : "Carica precedenti";
    if (older && older.textContent !== olderLabel) older.textContent = olderLabel;
    const rows = grouped.slice(0, limit).map((group) => {
      const e = group.latest;
      const actors = group.actors.length ? group.actors : [e.pubkey];
      const person = actors[0];
      const isMulti = actors.length > 1;
      const read = group.events.every((x) => isRead(x.id));
      const target = group.target;
      const said = verbFor(group);
      const badgeKind = group.kind;
      // For reactions/reposts/approvals/zaps, quote the note they refer to (and fetch it if missing).
      const about = GROUPED_KINDS.has(group.kind) && target?.id ? getNote(target.id) : null;
      if (GROUPED_KINDS.has(group.kind) && target?.page === "thread" && target.id && !about) requestNote(target.id);
      const quoted = about ? renderText(about.content, { event: about }) : "";
      const body = said.text && !said.emoji ? renderText(said.text, { event: e }) : "";
      const zapBody = group.kind === 9735 && group.zapComments.length
        ? group.zapComments.map((item) => {
            const rendered = renderText(item.comment, { event: item.event });
            return isMulti
              ? `<div class="notification-zap-comment"><button type="button" class="profile-link" data-user-content data-who="${esc(item.actor)}">${identityLabel(item.actor, getProfile(item.actor))}</button><span class="notification-zap-text note-content" data-user-content>${rendered}</span></div>`
              : `<div class="notification-preview note-content" data-user-content>${rendered}</div>`;
          }).join("")
        : "";
      const visibleActors = actors.slice(0, MAX_GROUP_AVATARS);
      const rail = isMulti
        ? `<div class="note-rail notification-rail"><span class="notification-group-icon badge-${badgeKind}" aria-hidden="true">${icon(BADGES[badgeKind] || "bell", 20)}</span></div>`
        : `<div class="note-rail notification-rail">${avatar(person, getProfile(person))}<span class="notification-badge badge-${badgeKind}" aria-hidden="true">${icon(BADGES[badgeKind] || "bell", 12)}</span></div>`;
      const avatarStrip = isMulti
        ? `<div class="notification-avatars">${visibleActors.map((key) => avatar(key, getProfile(key))).join("")}${actors.length > MAX_GROUP_AVATARS ? `<span class="notification-more-actors" aria-label="e altre ${actors.length - MAX_GROUP_AVATARS} persone">+${actors.length - MAX_GROUP_AVATARS}</span>` : ""}${group.kind === 9735 ? `<span class="notification-zap-total">${icon("zap", 13)}<span>${esc(said.sats)} sat</span></span>` : ""}</div>`
        : "";
      const reactionsMarkup = isMulti && group.kind === 7 && group.reactions.length
        ? renderReactionChips(group.reactions)
        : !isMulti && said.emoji && privacyEnabled("media")
          ? `<p class="notification-preview">${renderCustomEmoji(said.emoji, said.text)}</p>`
          : !isMulti && said.text
            ? `<div class="notification-preview note-content" data-user-content>${said.emoji ? esc(said.text) : body}</div>`
            : "";
      return {
        id: group.id,
        revision: JSON.stringify([
          group.events.map((x) => x.id),
          read,
          visibleActors.map((k) => getProfile(k)),
          String(group.totalMillisats),
          said,
          body,
          zapBody,
          quoted,
          about?.id || "",
          privacyRevision(),
          preferencesRevision(),
        ]),
        render: () => `<article class="note notification-item ${isMulti ? "notification-group " : ""}${read ? "" : "unread"}" data-note-id="${esc(group.id)}" data-open-target="${target ? esc(group.id) : ""}">`
          + rail
          + `<div class="note-body">${avatarStrip}<div class="notification-person">${renderActors(actors, said.head)}${timeMarkup(e.created_at)}</div>`
          + reactionsMarkup
          + zapBody
          + (quoted ? `<div class="notification-quoted note-content" data-user-content>${quoted}</div>` : "")
          + `<div class="notification-actions">${target ? `<button type="button" class="text-button" data-open-notification="${esc(group.id)}">Apri</button>` : ""}<button type="button" class="text-button" data-read-notification="${esc(group.id)}">${read ? "Letta" : "Segna letta"}</button></div></div></article>`,
      };
    });
    const list = root.querySelector(".notification-list");
    updateFeed(list, rows.length ? rows : '<p class="empty">Nessuna notifica in questo filtro.</p>');
    list.querySelectorAll("[data-who]").forEach((b) => b.onclick = () => onProfile(b.dataset.who));
    list.querySelectorAll("[data-read-notification]").forEach((b) => b.onclick = () => {
      const group = groupMap.get(b.dataset.readNotification);
      if (group) { markRead(group.events); onChange(); draw(); }
    });
    const open = (groupId) => {
      const group = groupMap.get(groupId);
      if (!group) return;
      markRead(group.events); onChange(); onOpen(group.target);
    };
    list.querySelectorAll("[data-open-notification]").forEach((b) => b.onclick = () => open(b.dataset.openNotification));
    // The whole row opens its target, like every other note row, without stealing text selection or media controls.
    list.onclick = (event) => {
      const row = event.target.closest(".notification-item[data-open-target]");
      if (!row?.dataset.openTarget || event.target.closest("a,button,summary,video,audio,.audio-player,details") || window.getSelection()?.toString()) return;
      open(row.dataset.openTarget);
    };
  }
  return {
    render() {
      if (!getIdentity()) { container.innerHTML = '<p class="empty">Connetti la tua identità.</p>'; return; }
      if (!container.querySelector("#notifications-view")) {
        restart();
        container.innerHTML = `<section id="notifications-view"><div class="notification-toolbar"><div class="feed-mode-tabs" id="notification-filter" role="group" aria-label="Tipo di notifica">${Object.entries(FILTERS).map(([key, label]) => `<button type="button" data-notification-filter="${key}" aria-pressed="${key === filter}">${label}</button>`).join("")}</div><div class="message-controls"><label><input id="notification-unread" type="checkbox" ${unread ? "checked" : ""}> Solo non lette</label><button type="button" id="notification-read-all">Segna tutte come lette</button></div></div><div class="new-notes"><button type="button" id="notification-new" hidden></button></div><div class="notification-list" aria-live="polite"></div><div class="notification-more"><button type="button" id="notification-older">Carica precedenti</button></div></section>`;
        container.querySelector("#notification-filter").onclick = (e) => {
          const button = e.target.closest("[data-notification-filter]");
          if (!button) return;
          filter = button.dataset.notificationFilter;
          restart();
          container.querySelectorAll("[data-notification-filter]").forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
          draw();
        };
        container.querySelector("#notification-unread").onchange = (e) => { unread = e.target.checked; restart(); draw(); };
        container.querySelector("#notification-read-all").onclick = () => { markRead(getItems()); onChange(); draw(); };
        container.querySelector("#notification-new").onclick = () => { restart(); draw(); };
        container.querySelector("#notification-older").onclick = async (e) => {
          // Rows already here come first; only then is the network asked for older ones.
          if (hiddenRows) { limit += PAGE_ROWS; draw(); return; }
          const button = e.currentTarget; button.disabled = true;
          try { await more(filter === "all" ? null : kinds[filter]); snapshot = null; limit += PAGE_ROWS; draw(); } catch (error) { onError(error.message); }
          finally { if (button.isConnected) button.disabled = false; }
        };
        // Reaching the end of the mounted rows shows the next ones already received, never a network request.
        nearEnd?.disconnect();
        nearEnd = globalThis.IntersectionObserver
          ? new IntersectionObserver((entries) => {
              if (!hiddenRows || !entries.some((entry) => entry.isIntersecting)) return;
              limit += PAGE_ROWS;
              draw();
            }, { rootMargin: "800px 0px" })
          : null;
        nearEnd?.observe(container.querySelector(".notification-more"));
      }
      draw();
    },
    refresh() { if (container.querySelector("#notifications-view") && frame === null) frame = requestAnimationFrame(draw); },
    reset() { restart(); },
  };
}
