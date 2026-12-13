import { avatar } from "./profile-card.js";
import { icon } from "./icons.js";
import { escapeHtml as esc } from "../lib/content.js";
import { profileName } from "../services/profiles.js";
import { translate } from "../i18n/index.js";

// The menu behind the signed-in button in the header: the accounts that stay signed in (click one to switch), then
// "add account" and "log out". It only draws and reports choices; main.js owns every session change.
export function createAccountMenu({
  anchor,
  getAccounts,
  getActive,
  getProfile,
  requestProfile,
  canAdd = () => true,
  onSwitch,
  onAdd,
  onRemove,
  onLogout,
}) {
  let menu = null;

  const kindLabel = (account) => (account.kind === "nip46" ? "Signer remoto" : "Estensione");

  function markup() {
    const active = getActive();
    const rows = getAccounts().map((account) => {
      requestProfile(account.identity);
      const profile = getProfile(account.identity);
      const name = profileName(account.identity, profile);
      const current = account.identity === active;
      return `<div class="account-row${current ? " is-active" : ""}"><button type="button" role="menuitemradio" aria-checked="${current}" class="account-pick" data-account="${account.identity}">${avatar(account.identity, profile, { interactive: false })}<span class="account-meta"><strong data-user-content data-profile-name="${account.identity}">${esc(name)}</strong><small>${esc(kindLabel(account))}</small></span>${current ? `<span class="account-check" aria-hidden="true">${icon("check", 16)}</span>` : ""}</button>${current ? "" : `<button type="button" class="account-remove icon-button" data-account-remove="${account.identity}" aria-label="${esc(translate("Rimuovi questo account da questo browser"))}: ${esc(name)}" title="Rimuovi da questo browser">${icon("close", 14)}</button>`}</div>`;
    });
    return `<div class="account-list" role="group" aria-label="Account collegati">${rows.join("")}</div><div class="account-actions"><button type="button" role="menuitem" data-account-add ${canAdd() ? "" : "disabled"}>${icon("plus", 18)}<span>Aggiungi account</span></button><button type="button" role="menuitem" data-account-logout>${icon("logout", 18)}<span>Logout</span></button></div>`;
  }

  function place() {
    if (!menu) return;
    const rect = anchor.getBoundingClientRect();
    menu.style.top = Math.round(rect.bottom + 8) + "px";
    menu.style.right = Math.max(12, Math.round(innerWidth - rect.right)) + "px";
  }

  const items = () => [...(menu?.querySelectorAll("[role^=menuitem]:not([disabled])") || [])];

  function close({ focus = true } = {}) {
    if (!menu) return;
    menu.remove();
    menu = null;
    anchor.setAttribute("aria-expanded", "false");
    if (focus && anchor.isConnected) anchor.focus({ preventScroll: true });
  }

  function choose(action) {
    close({ focus: false });
    action();
  }

  function open() {
    if (menu) return;
    menu = document.createElement("div");
    menu.className = "account-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Account");
    menu.innerHTML = markup();
    document.body.append(menu);
    anchor.setAttribute("aria-expanded", "true");
    place();
    menu.addEventListener("click", (event) => {
      const pick = event.target.closest("[data-account]");
      if (pick) return choose(() => onSwitch(pick.dataset.account));
      const remove = event.target.closest("[data-account-remove]");
      if (remove) {
        onRemove(remove.dataset.accountRemove);
        return refresh();
      }
      if (event.target.closest("[data-account-add]")) return choose(onAdd);
      if (event.target.closest("[data-account-logout]")) return choose(onLogout);
    });
    menu.addEventListener("keydown", (event) => {
      const all = items();
      const at = all.indexOf(document.activeElement);
      const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key];
      if (move === undefined) return;
      event.preventDefault();
      all[(move + all.length) % all.length]?.focus();
    });
    (menu.querySelector('[aria-checked="true"]') || items()[0])?.focus({ preventScroll: true });
  }

  // The list changed (a profile arrived, an account was removed): redraw without losing the open state.
  function refresh() {
    if (!menu) return;
    const focused = document.activeElement?.closest?.("[data-account], [data-account-add], [data-account-logout]");
    const selector = focused?.dataset.account ? `[data-account="${focused.dataset.account}"]` : focused?.hasAttribute("data-account-add") ? "[data-account-add]" : focused ? "[data-account-logout]" : null;
    menu.innerHTML = markup();
    if (selector) menu.querySelector(selector)?.focus({ preventScroll: true });
  }

  document.addEventListener("pointerdown", (event) => {
    if (menu && !menu.contains(event.target) && !anchor.contains(event.target)) close({ focus: false });
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menu) {
      event.preventDefault();
      close();
    }
  });
  window.addEventListener("resize", place);

  return {
    toggle() {
      if (menu) close();
      else open();
    },
    close,
    refresh,
    isOpen: () => !!menu,
  };
}
