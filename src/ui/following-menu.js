import { icon } from "./icons.js";
import { translate } from "../i18n/index.js";

export function createFollowingMenu({ isRepliesEnabled, onSelect }) {
  let menu = null, trigger = null, ignoredEvent = null;

  function close({ focus = false } = {}) {
    menu?.remove();
    menu = null;
    ignoredEvent = null;
    if (trigger?.isConnected) {
      trigger.setAttribute("aria-expanded", "false");
      if (focus) trigger.focus({ preventScroll: true });
    }
    trigger = null;
  }

  function place() {
    if (!menu || !trigger?.isConnected) return close({ focus: false });
    const rect = trigger.getBoundingClientRect();
    menu.style.left = Math.max(12, Math.min(innerWidth - menu.offsetWidth - 12, rect.left)) + "px";
    menu.style.top = Math.max(12, rect.bottom + menu.offsetHeight + 6 < innerHeight ? rect.bottom + 6 : rect.top - menu.offsetHeight - 6) + "px";
  }

  document.addEventListener("click", (event) => {
    if (event === ignoredEvent) { ignoredEvent = null; return; }
    if (menu && !menu.contains(event.target) && !trigger?.contains(event.target)) close({ focus: false });
  });
  document.addEventListener("keydown", (event) => {
    if (!menu) return;
    if (event.key === "Escape") { event.preventDefault(); close({ focus: true }); }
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
    isOpen: () => !!menu,
    open(button, { toggle = true, ignoreEvent = null } = {}) {
      if (toggle && menu && trigger === button) return close({ focus: true });
      close({ focus: false });
      trigger = button;
      ignoredEvent = ignoreEvent;
      trigger.setAttribute("aria-expanded", "true");
      const replies = !!isRepliesEnabled();
      menu = document.createElement("div");
      menu.className = "following-menu float";
      menu.setAttribute("role", "menu");
      menu.setAttribute("aria-label", translate("Tipo di note"));
      const option = (value, label, active) =>
        `<button type="button" role="menuitemradio" data-following-replies="${value}" aria-checked="${active}"><span class="following-menu-check" aria-hidden="true">${active ? icon("check", 16) : ""}</span><span>${translate(label)}</span></button>`;
      menu.innerHTML = option("false", "Solo note", !replies) + option("true", "Note e risposte", replies);
      menu.querySelectorAll("[data-following-replies]").forEach((btn) => {
        btn.onclick = () => {
          const next = btn.dataset.followingReplies === "true";
          close({ focus: true });
          onSelect(next);
        };
      });
      document.body.append(menu);
      place();
      (menu.querySelector('[aria-checked="true"]') || menu.querySelector("button"))?.focus();
    },
    close,
  };
}
