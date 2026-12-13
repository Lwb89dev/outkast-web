import { rememberEmoji } from "./emoji-data.js";
import { escapeHtml as esc, renderCustomEmoji } from "../lib/content.js";
import { privacyEnabled } from "../services/privacy.js";
import { isNewShortcode, reactionContent, reactionTags, builtinEmojiPath } from "../services/custom-emoji.js";
import { mountEmojiBrowser } from "./emoji-browser.js";
import { outkastPack } from "./outkast-emoji.js";
import { icon } from "./icons.js";

const QUICK = ["❤️", "👍", "🔥", "😂", "🙏", "🎉", "🤙", "😮"];

// The popover behind a note's emoji button: quick reactions, the person's own custom emoji (NIP-30), a form to
// add one, and the full emoji set. Picking calls onPick(note, { content, tags, label }); nothing is sent from here.
export function createReactionPicker({ getIdentity, library, onPick, message = () => {} }) {
  let panel = null,
    trigger = null,
    note = null,
    custom = [],
    editing = false, hoverOpen = false, leaveTimer;

  const close = ({ focus = true } = {}) => {
    clearTimeout(leaveTimer);
    panel?.remove();
    panel = null;
    editing = false;
    trigger?.setAttribute("aria-expanded", "false");
    if (focus && trigger?.isConnected) trigger.focus({ preventScroll: true });
    trigger = null;
  };
  const pick = (reaction) => {
    const target = note;
    close();
    onPick(target, reaction);
  };
  const picture = (emoji) =>
    privacyEnabled("media")
      ? renderCustomEmoji(emoji)
      : `<span class="custom-emoji-name">:${esc(emoji.shortcode)}:</span>`;

  function drawCustom() {
    const host = panel?.querySelector(".reaction-custom");
    if (!host) return;
    const personal = custom.filter((e) => !builtinEmojiPath(e.url));
    host.innerHTML = personal.length
      ? personal
          .map(
            (e) =>
              `<button type="button" data-react-custom="${esc(e.shortcode)}" title=":${esc(e.shortcode)}:" aria-label="${esc(editing ? `Rimuovi :${e.shortcode}:` : `:${e.shortcode}:`)}">${picture(e)}${editing ? `<span class="custom-emoji-remove" aria-hidden="true">${icon("close", 12)}</span>` : ""}</button>`,
          )
          .join("")
      : '<p class="reaction-empty">Non hai ancora emoji personalizzate: aggiungine una qui sotto.</p>';
    const toggle = panel.querySelector("[data-react-edit]");
    if (toggle) {
      toggle.hidden = !personal.length;
      toggle.setAttribute("aria-pressed", String(editing));
      toggle.textContent = editing ? "Fatto" : "Modifica";
    }
  }
  function drawAll() {
    const host = panel?.querySelector(".reaction-all-grid");
    if (!host || host.dataset.ready) return;
    host.dataset.ready = "true";
    mountEmojiBrowser(host, { onPick: (emoji) => pick({ content: emoji, tags: [], label: emoji }),
      onCustomPick: (emoji) => pick({ content: reactionContent(emoji), tags: reactionTags(note, emoji).slice(3), label: emoji.name }),
      onInstall: async () => { custom = await library.installPack(outkastPack()); drawCustom(); },
    });
  }

  async function open(button, target, { focus = true } = {}) {
    if (!target) return;
    if (!getIdentity()) return message("Connetti la tua identità.");
    const same = panel && trigger === button;
    if (same) {
      if (focus) { hoverOpen = false; panel.querySelector("button")?.focus({ preventScroll: true }); }
      return;
    }
    close({ focus: false });
    trigger = button;
    trigger.setAttribute("aria-expanded", "true");
    hoverOpen = !focus;
    note = target;
    custom = library.cached();
    panel = document.createElement("div");
    panel.className = "reaction-picker";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Scegli una reazione");
    panel.innerHTML = `<div class="reaction-quick" role="group" aria-label="Reazioni rapide">${QUICK.map((e) => `<button type="button" data-react-unicode="${e}" aria-label="${e}">${e}</button>`).join("")}</div>
<div class="reaction-head"><strong>Le tue emoji</strong><button type="button" class="text-button" data-react-edit aria-pressed="false" hidden>Modifica</button></div>
<div class="reaction-custom" role="group" aria-label="Emoji personalizzate"></div>
<details class="reaction-add"><summary>Aggiungi un’emoji personalizzata</summary>
<form class="reaction-form" novalidate><label>Nome<input name="shortcode" maxlength="32" autocomplete="off" placeholder="pepe_felice" required></label><label>Indirizzo dell’immagine (https)<input name="url" type="url" inputmode="url" autocomplete="off" placeholder="https://…/emoji.png" required></label><button type="submit" class="primary">Aggiungi</button><p class="reaction-status" role="status"></p></form></details>
<details class="reaction-all" open><summary>Tutte le emoji</summary><div class="reaction-all-grid"></div></details>`;
    document.body.append(panel);
    drawCustom();
    drawAll();
    place();
    if (focus) panel.querySelector("button")?.focus({ preventScroll: true });
    panel.querySelector(".reaction-all").addEventListener("toggle", (event) => {
      if (event.target.open) drawAll();
      place();
    });
    panel.querySelector(".reaction-add").addEventListener("toggle", place);
    panel.addEventListener("click", (event) => {
      const unicode = event.target.closest("[data-react-unicode]");
      if (unicode) {
        rememberEmoji(unicode.dataset.reactUnicode);
        return pick({ content: unicode.dataset.reactUnicode, tags: [], label: unicode.dataset.reactUnicode });
      }
      const chosen = event.target.closest("[data-react-custom]");
      if (chosen) {
        const emoji = custom.find((e) => e.shortcode === chosen.dataset.reactCustom);
        if (!emoji) return;
        if (editing) {
          chosen.disabled = true;
          library
            .remove(emoji.shortcode)
            .then((all) => {
              custom = all;
              drawCustom();
              message("Emoji rimossa dalla tua lista.");
            })
            .catch((err) => {
              chosen.disabled = false;
              message(err.message);
            });
          return;
        }
        return pick({ content: reactionContent(emoji), tags: reactionTags(note, emoji).slice(3), label: ":" + emoji.shortcode + ":" });
      }
      if (event.target.closest("[data-react-edit]")) {
        editing = !editing;
        drawCustom();
      }
    });
    panel.querySelector(".reaction-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget,
        status = form.querySelector(".reaction-status"),
        submit = form.querySelector("button[type=submit]");
      const shortcode = form.elements.shortcode.value.trim().replace(/^:|:$/g, ""),
        url = form.elements.url.value.trim();
      form.classList.remove("has-error");
      if (!isNewShortcode(shortcode)) {
        form.classList.add("has-error");
        status.textContent = "Il nome può avere solo lettere, numeri e _ (massimo 32 caratteri).";
        return form.elements.shortcode.focus();
      }
      submit.disabled = true;
      status.textContent = "Salvataggio nella tua lista di emoji…";
      try {
        custom = await library.add({ shortcode, url });
        form.reset();
        status.textContent = "Emoji aggiunta: ora la trovi tra le tue emoji.";
        drawCustom();
        place();
      } catch (err) {
        form.classList.add("has-error");
        status.textContent = err.message || "Non sono riuscito ad aggiungere l’emoji.";
      } finally {
        submit.disabled = false;
      }
    });
    // Refresh from the relays: emoji added from another app, and the packs linked from the list.
    try {
      const identity = getIdentity();
      const all = await library.load();
      if (panel && getIdentity() === identity) {
        custom = all;
        drawCustom();
        place();
      }
    } catch {}
  }

  // On a desktop the panel opens next to its button; on a phone the stylesheet makes it a bottom sheet.
  function place() {
    if (!panel || !trigger) return;
    if (!globalThis.matchMedia?.("(min-width: 900px)").matches) {
      panel.style.left = panel.style.top = "";
      return;
    }
    const rect = trigger.getBoundingClientRect(),
      width = Math.min(360, innerWidth - 24),
      height = panel.offsetHeight;
    let top = rect.bottom + 8;
    if (top + height > innerHeight - 12) top = Math.max(12, rect.top - height - 8);
    panel.style.width = width + "px";
    panel.style.left = Math.max(12, Math.min(innerWidth - width - 12, rect.left - 24)) + "px";
    panel.style.top = Math.max(12, top) + "px";
  }

  document.addEventListener("click", (event) => {
    // A click on any reaction button belongs to open(): it toggles or moves the picker, and the button may live in a
    // menu that is not inside the trigger.
    if (panel && !panel.contains(event.target) && !trigger?.contains(event.target) && !event.target.closest?.("[data-react]")) close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && panel) {
      event.preventDefault();
      close();
    }
  });
  document.addEventListener("pointerover", (event) => {
    if (panel?.contains(event.target) || trigger?.contains(event.target)) clearTimeout(leaveTimer);
  });
  document.addEventListener("pointerout", (event) => {
    if (!panel || !hoverOpen || (!panel.contains(event.target) && !trigger?.contains(event.target))) return;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => {
      if (hoverOpen && panel && !panel.matches(":hover") && !trigger?.matches(":hover") && !panel.contains(document.activeElement)) close({ focus: false });
    }, 250);
  });
  window.addEventListener("scroll", () => panel && globalThis.matchMedia?.("(min-width: 900px)").matches && place(), { passive: true });
  window.addEventListener("resize", place);
  return { open, close, isOpen: () => !!panel };
}
