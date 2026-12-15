import { icon } from "./icons.js";
import { translate } from "../i18n/index.js";

export function createRepostMenu({ isReposted, onRepost, onQuote }) {
  let menu = null, trigger = null;

  function close({ focus = true } = {}) {
    menu?.remove();
    menu = null;
    trigger?.setAttribute("aria-expanded", "false");
    if (focus && trigger?.isConnected) trigger.focus({ preventScroll: true });
    trigger = null;
  }

  function place() {
    if (!menu || !trigger?.isConnected) return close({ focus: false });
    const rect = trigger.getBoundingClientRect();
    const centered = rect.left + rect.width / 2 - menu.offsetWidth / 2;
    menu.style.left = Math.max(12, Math.min(innerWidth - menu.offsetWidth - 12, centered)) + "px";
    menu.style.top = Math.max(12, rect.bottom + menu.offsetHeight + 8 < innerHeight ? rect.bottom + 8 : rect.top - menu.offsetHeight - 8) + "px";
  }

  document.addEventListener("click", (event) => {
    if (menu && !menu.contains(event.target) && !trigger?.contains(event.target)) close({ focus: false });
  });
  document.addEventListener("keydown", (event) => {
    if (!menu) return;
    if (event.key === "Escape") { event.preventDefault(); close(); }
    if (event.key === "Tab") close({ focus: false });
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const buttons = [...menu.querySelectorAll("button")];
      const index = buttons.indexOf(document.activeElement);
      buttons[
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? buttons.length - 1
            : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length
      ]?.focus();
    }
  });
  window.addEventListener("resize", () => menu && place());
  window.addEventListener("scroll", () => menu && place(), { passive: true });

  return {
    open(button, note) {
      if (menu && trigger === button) return close();
      close({ focus: false });
      trigger = button;
      trigger.setAttribute("aria-expanded", "true");
      const active = !!isReposted(note);
      menu = document.createElement("div");
      menu.className = "repost-menu float";
      menu.setAttribute("role", "menu");
      menu.setAttribute("aria-label", translate("Ripubblica o cita"));
      menu.innerHTML = `<button type="button" role="menuitem" data-repost-confirm${active ? " data-repost-undo" : ""}>${icon("repost")}<span>${active ? "Annulla repost" : "Ripubblica"}</span></button><button type="button" role="menuitem" data-repost-quote>${icon("quote")}<span>Cita nota</span></button>`;
      menu.querySelector("[data-repost-confirm]").onclick = () => {
        close();
        onRepost(note);
      };
      menu.querySelector("[data-repost-quote]").onclick = () => {
        close({ focus: false });
        onQuote(note, button);
      };
      document.body.append(menu);
      place();
      menu.querySelector("button").focus();
    },
    close,
  };
}
