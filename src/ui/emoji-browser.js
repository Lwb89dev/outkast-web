import { EMOJI_GROUPS, EMOJI_COUNT, emojiName, filterEmoji, recentEmoji, rememberEmoji } from "./emoji-data.js";
import { escapeHtml as esc } from "../lib/content.js";
import { translate } from "../i18n/index.js";
import { OUTKAST_EMOJI } from "./outkast-emoji.js";
import { privacyEnabled } from "../services/privacy.js";

// Render one page of a category, not thousands of buttons on a phone.
export function mountEmojiBrowser(host, { storage = globalThis.localStorage, onPick, onCustomPick, onInstall }) {
  const recent = recentEmoji(storage);
  const groups = recent.length ? [{ id: "recent", label: "Usate di recente", icon: "🕘", items: recent }, ...EMOJI_GROUPS] : EMOJI_GROUPS;
  let active = groups[0].id, query = "", tone = "all", limit = 96, kind = "unicode";
  host.innerHTML = `<div class="emoji-search-controls"><label class="sr-only">Cerca emoji</label><input type="search" class="emoji-search" aria-label="Cerca emoji" placeholder="Cerca emoji"><select class="emoji-tone" aria-label="Tonalità della pelle"><option value="all">Tutte le tonalità</option><option value="base">Senza tonalità</option>${[1, 2, 3, 4, 5].map((n) => `<option value="${n}">${String.fromCodePoint(0x1f3fa + n)}</option>`).join("")}</select></div><div class="emoji-tabs" role="tablist" aria-label="Categorie di emoji">${groups.map((g) => `<button type="button" role="tab" data-emoji-group="${g.id}" aria-selected="${g.id === active}" title="${esc(g.label)}" aria-label="${esc(g.label)}">${g.icon}</button>`).join("")}</div><div class="emoji-results"><div class="emoji-grid" role="group" aria-label="Emoji"></div><p class="emoji-result-count" role="status"></p><button type="button" class="emoji-more">Mostra altre emoji</button></div>`;
  if (onCustomPick) {
    host.insertAdjacentHTML("afterbegin", '<div class="emoji-kinds" role="group" aria-label="Set di emoji"><button type="button" data-emoji-kind="unicode" aria-pressed="true">Emoji</button><button type="button" data-emoji-kind="outkast" aria-pressed="false">OUTKAST · 132</button></div>');
    host.insertAdjacentHTML("beforeend", '<div class="emoji-pack-publish" hidden><p>Rende il set pubblico sui relay e lo aggiunge alle tue emoji.</p><button type="button" data-install-outkast>Pubblica il set OUTKAST</button><p class="emoji-pack-status" role="status"></p></div>');
    host.querySelector("[data-install-outkast]").onclick = async (e) => {
      if (!onInstall) return;
      const button = e.currentTarget; button.disabled = true;
      try { await onInstall(); host.querySelector(".emoji-pack-status").textContent = translate("Set OUTKAST pubblicato e aggiunto alle tue emoji."); }
      catch (error) { host.querySelector(".emoji-pack-status").textContent = translate(error.message); }
      finally { button.disabled = false; }
    };
  }
  function draw() {
    host.querySelector(".emoji-tone").hidden = kind === "outkast";
    host.querySelector(".emoji-tabs").hidden = kind === "outkast";
    host.querySelectorAll("[data-emoji-kind]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.emojiKind === kind)));
    const publish = host.querySelector(".emoji-pack-publish"); if (publish) publish.hidden = kind !== "outkast";
    if (kind === "outkast") {
      const matching = new Set(filterEmoji(OUTKAST_EMOJI.map((e) => e.emoji), query));
      const found = OUTKAST_EMOJI.filter((e) => matching.has(e.emoji));
      const grid = host.querySelector(".emoji-grid"); grid.classList.add("outkast-grid");
      grid.innerHTML = found.slice(0, limit).map((e) => `<button type="button" data-outkast-emoji="${e.shortcode}" aria-label="OUTKAST ${esc(e.name)}" title="${esc(e.name)}">${privacyEnabled("media") ? `<img src="${e.previewUrl}" alt="${esc(e.name)}" loading="lazy" decoding="async">` : e.emoji}</button>`).join("");
      host.querySelector(".emoji-result-count").textContent = `${Math.min(limit, found.length)} / ${found.length} OUTKAST`;
      host.querySelector(".emoji-more").hidden = limit >= found.length; return;
    }
    host.querySelector(".emoji-grid").classList.remove("outkast-grid");
    const items = query ? EMOJI_GROUPS.flatMap((g) => g.items) : groups.find((g) => g.id === active).items;
    const found = filterEmoji(items, query, tone);
    host.querySelector(".emoji-grid").innerHTML = found.slice(0, limit).map((emoji) => `<button type="button" data-emoji="${emoji}" title="${esc(emojiName(emoji))}" aria-label="${esc(emojiName(emoji))}">${emoji}</button>`).join("");
    host.querySelectorAll("[data-emoji-group]").forEach((tab) => tab.setAttribute("aria-selected", String(tab.dataset.emojiGroup === active)));
    host.querySelector(".emoji-result-count").textContent = `${Math.min(limit, found.length)} / ${found.length} · ${EMOJI_COUNT} ${translate("emoji")}`;
    host.querySelector(".emoji-more").hidden = limit >= found.length;
  }
  host.querySelector(".emoji-search").oninput = (e) => { query = e.target.value; limit = 96; draw(); };
  host.querySelector(".emoji-tone").onchange = (e) => { tone = e.target.value; limit = 96; draw(); };
  host.onclick = (event) => {
    const type = event.target.closest("[data-emoji-kind]");
    if (type) { kind = type.dataset.emojiKind; query = ""; host.querySelector(".emoji-search").value = ""; limit = kind === "outkast" ? 36 : 96; draw(); return; }
    const custom = event.target.closest("[data-outkast-emoji]");
    if (custom) { onCustomPick?.(OUTKAST_EMOJI.find((e) => e.shortcode === custom.dataset.outkastEmoji)); return; }
    const tab = event.target.closest("[data-emoji-group]");
    if (tab) { active = tab.dataset.emojiGroup; query = ""; host.querySelector(".emoji-search").value = ""; limit = 96; draw(); return; }
    if (event.target.closest(".emoji-more")) { limit += kind === "outkast" ? 36 : 96; draw(); return; }
    const button = event.target.closest("[data-emoji]");
    if (button) { rememberEmoji(button.dataset.emoji, storage); onPick(button.dataset.emoji); }
  };
  draw();
}
