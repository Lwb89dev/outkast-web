import { EMOJI_GROUPS, EMOJI_COUNT, emojiName, filterEmoji, recentEmoji, rememberEmoji } from "./emoji-data.js";
import { escapeHtml as esc } from "../lib/content.js";
import { translate } from "../i18n/index.js";
import { OUTKAST_EMOJI } from "./outkast-emoji.js";
import { privacyEnabled } from "../services/privacy.js";

// Render one page of a category, not thousands of buttons on a phone, and reuse
// button/image nodes so switching packs, loading more, or reopening never reloads images.
// With a `host` both panes are appended to it; without one the caller places `controls` and `results` itself.
export function mountEmojiBrowser(host, { storage = globalThis.localStorage, onPick, onCustomPick, onInstall }) {
  let recentKey = "";
  let groups = [];
  let active = EMOJI_GROUPS[0].id;
  let query = "", tone = "all", limit = 96, kind = "unicode";
  let lastMediaAllowed = privacyEnabled("media");
  const unicodeNodes = new Map();
  const outkastNodes = new Map();

  // Two panes so a caller can put the controls (pack, search, categories) and the grid in different places.
  const controlsEl = document.createElement("div");
  controlsEl.className = "emoji-controls";
  const resultsEl = document.createElement("div");
  resultsEl.className = "emoji-results-pane";
  controlsEl.innerHTML = `${onCustomPick ? '<div class="emoji-kinds" role="group" aria-label="Set di emoji"><button type="button" data-emoji-kind="unicode" aria-pressed="true">Emoji</button><button type="button" data-emoji-kind="outkast" aria-pressed="false">OUTKAST · 132</button></div>' : ""}<div class="emoji-search-controls"><label class="sr-only">Cerca emoji</label><input type="search" class="emoji-search" aria-label="Cerca emoji" placeholder="Cerca emoji"><select class="emoji-tone" aria-label="Tonalità della pelle"><option value="all">Tutte le tonalità</option><option value="base">Senza tonalità</option>${[1, 2, 3, 4, 5].map((n) => `<option value="${n}">${String.fromCodePoint(0x1f3fa + n)}</option>`).join("")}</select></div><div class="emoji-tabs" role="tablist" aria-label="Categorie di emoji"></div>`;
  resultsEl.innerHTML = `<div class="emoji-results"><div class="emoji-grid" role="group" aria-label="Emoji"></div><p class="emoji-result-count" role="status"></p><button type="button" class="emoji-more">Mostra altre emoji</button></div>${onCustomPick ? '<div class="emoji-pack-publish" hidden><p>Rende il set pubblico sui relay e lo aggiunge alle tue emoji.</p><button type="button" data-install-outkast>Pubblica il set OUTKAST</button><p class="emoji-pack-status" role="status"></p></div>' : ""}`;
  host?.append(controlsEl, resultsEl);
  if (onCustomPick) {
    resultsEl.querySelector("[data-install-outkast]").onclick = async (e) => {
      if (!onInstall) return;
      const button = e.currentTarget; button.disabled = true;
      try { await onInstall(); resultsEl.querySelector(".emoji-pack-status").textContent = translate("Set OUTKAST pubblicato e aggiunto alle tue emoji."); }
      catch (error) { resultsEl.querySelector(".emoji-pack-status").textContent = translate(error.message); }
      finally { button.disabled = false; }
    };
  }

  const tabsEl = controlsEl.querySelector(".emoji-tabs");
  const gridEl = resultsEl.querySelector(".emoji-grid");
  const countEl = resultsEl.querySelector(".emoji-result-count");
  const moreEl = resultsEl.querySelector(".emoji-more");
  const searchEl = controlsEl.querySelector(".emoji-search");
  const toneEl = controlsEl.querySelector(".emoji-tone");
  const publishEl = resultsEl.querySelector(".emoji-pack-publish");

  function syncGroups({ initial = false } = {}) {
    const recent = recentEmoji(storage);
    const nextKey = recent.join(",");
    if (!initial && nextKey === recentKey) return false;
    recentKey = nextKey;
    groups = recent.length ? [{ id: "recent", label: "Usate di recente", icon: "🕘", items: recent }, ...EMOJI_GROUPS] : EMOJI_GROUPS;
    if (initial || !groups.some((g) => g.id === active)) active = groups[0].id;
    tabsEl.innerHTML = groups.map((g) => `<button type="button" role="tab" data-emoji-group="${g.id}" aria-selected="${g.id === active}" title="${esc(g.label)}" aria-label="${esc(g.label)}">${g.icon}</button>`).join("");
    return true;
  }

  function unicodeButton(emoji) {
    let button = unicodeNodes.get(emoji);
    if (!button) {
      const name = emojiName(emoji);
      button = document.createElement("button");
      button.type = "button";
      button.dataset.emoji = emoji;
      button.title = name;
      button.setAttribute("aria-label", name);
      button.textContent = emoji;
      unicodeNodes.set(emoji, button);
    }
    return button;
  }

  function outkastButton(e, mediaAllowed) {
    let button = outkastNodes.get(e.shortcode);
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.dataset.outkastEmoji = e.shortcode;
      button.setAttribute("aria-label", `OUTKAST ${e.name}`);
      button.title = e.name;
      if (mediaAllowed) {
        const img = document.createElement("img");
        img.src = e.previewUrl;
        img.alt = e.name;
        img.decoding = "async";
        button.append(img);
      } else {
        button.textContent = e.emoji;
      }
      outkastNodes.set(e.shortcode, button);
    }
    return button;
  }

  function draw() {
    const mediaAllowed = privacyEnabled("media");
    if (mediaAllowed !== lastMediaAllowed) {
      lastMediaAllowed = mediaAllowed;
      outkastNodes.clear();
    }
    toneEl.hidden = kind === "outkast";
    tabsEl.hidden = kind === "outkast";
    controlsEl.querySelectorAll("[data-emoji-kind]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.emojiKind === kind)));
    if (publishEl) publishEl.hidden = kind !== "outkast";
    if (kind === "outkast") {
      const matching = new Set(filterEmoji(OUTKAST_EMOJI.map((e) => e.emoji), query));
      const found = OUTKAST_EMOJI.filter((e) => matching.has(e.emoji));
      gridEl.classList.add("outkast-grid");
      gridEl.replaceChildren(...found.slice(0, limit).map((e) => outkastButton(e, mediaAllowed)));
      countEl.textContent = `${Math.min(limit, found.length)} / ${found.length} OUTKAST`;
      moreEl.hidden = limit >= found.length;
      return;
    }
    gridEl.classList.remove("outkast-grid");
    const items = query ? EMOJI_GROUPS.flatMap((g) => g.items) : groups.find((g) => g.id === active).items;
    const found = filterEmoji(items, query, tone);
    gridEl.replaceChildren(...found.slice(0, limit).map(unicodeButton));
    tabsEl.querySelectorAll("[data-emoji-group]").forEach((tab) => tab.setAttribute("aria-selected", String(tab.dataset.emojiGroup === active)));
    countEl.textContent = `${Math.min(limit, found.length)} / ${found.length} · ${EMOJI_COUNT} ${translate("emoji")}`;
    moreEl.hidden = limit >= found.length;
  }

  searchEl.oninput = (e) => { query = e.target.value; limit = kind === "outkast" ? 36 : 96; draw(); };
  toneEl.onchange = (e) => { tone = e.target.value; limit = 96; draw(); };
  const onClick = (event) => {
    const type = event.target.closest("[data-emoji-kind]");
    if (type) { kind = type.dataset.emojiKind; query = ""; searchEl.value = ""; limit = kind === "outkast" ? 36 : 96; draw(); return; }
    const custom = event.target.closest("[data-outkast-emoji]");
    if (custom) { onCustomPick?.(OUTKAST_EMOJI.find((e) => e.shortcode === custom.dataset.outkastEmoji)); return; }
    const tab = event.target.closest("[data-emoji-group]");
    if (tab) { active = tab.dataset.emojiGroup; query = ""; searchEl.value = ""; limit = 96; draw(); return; }
    if (event.target.closest(".emoji-more")) { limit += kind === "outkast" ? 36 : 96; draw(); return; }
    const button = event.target.closest("[data-emoji]");
    if (button) { rememberEmoji(button.dataset.emoji, storage); onPick(button.dataset.emoji); }
  };
  controlsEl.onclick = resultsEl.onclick = onClick;

  syncGroups({ initial: true });
  draw();

  return {
    controls: controlsEl,
    results: resultsEl,
    // Called each time the browser is shown again: the pack, the category and every node stay as they were, but a
    // stale search would reopen on a filtered grid.
    refresh() {
      const groupsChanged = syncGroups();
      const mediaChanged = privacyEnabled("media") !== lastMediaAllowed;
      const staleQuery = query !== "";
      if (staleQuery) { query = ""; searchEl.value = ""; limit = kind === "outkast" ? 36 : 96; }
      if (staleQuery || mediaChanged || (groupsChanged && kind === "unicode" && active === "recent")) draw();
    },
    clearStatus() {
      const status = resultsEl.querySelector(".emoji-pack-status");
      if (status) status.textContent = "";
    },
  };
}
