import { initAvatarLoading } from "./remote-avatars.js";
import { escapeHtml } from "../lib/content.js";
import { avatarUrl, profileName } from "../services/profiles.js";
import { icon } from "./icons.js";
import { avatarAllowed } from "../services/privacy.js";
export function avatar(
  key,
  profile,
  { interactive = true, large = false, zoom = false } = {},
) {
  const name = profileName(key, profile),
    url = avatarAllowed(key) && avatarUrl(profile?.picture);
  // `zoom`: on a profile the picture itself opens enlarged (the card/profile it would link to is already open).
  if (zoom && url)
    return `<button type="button" class="avatar ${large ? "avatar-large" : ""} avatar-zoom" data-user-content data-open-picture aria-haspopup="dialog" aria-label="${escapeHtml(`Apri la foto profilo di ${name}`)}"><span aria-hidden="true">${escapeHtml(name.slice(0, 1).toUpperCase())}</span><img data-avatar-image="${key}" data-avatar-src="${escapeHtml(url)}" alt="${escapeHtml(name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer"></button>`;
  if (zoom) interactive = false;
  return `<${interactive ? "button" : "div"} ${interactive ? 'type="button"' : ""} class="avatar ${large ? "avatar-large" : ""}" data-user-content ${interactive ? `data-avatar-key="${key}" aria-haspopup="dialog" aria-label="${escapeHtml(name)}"` : ""}><span aria-hidden="true">${escapeHtml(name.slice(0, 1).toUpperCase())}</span>${url ? `<img data-avatar-image="${key}" data-avatar-src="${escapeHtml(url)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}</${interactive ? "button" : "div"}>`;
}
export function createProfileCards({
  getProfile,
  requestProfile,
  getIdentity,
  isFollowed,
  isMuted,
  isBlocked,
  onAction,
}) {
  initAvatarLoading();
  let card = null,
    key = null,
    trigger = null,
    closeTimer;
  const close = () => {
    clearTimeout(closeTimer);
    trigger?.setAttribute("aria-expanded", "false");
    trigger?.removeAttribute("aria-controls");
    card?.remove();
    card = null;
    key = null;
  };
  const later = () => {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (
        !card?.contains(document.activeElement) &&
        !card?.matches(":hover") &&
        !trigger?.matches(":hover") &&
        document.activeElement !== trigger
      )
        close();
    }, 220);
  };
  function positionCard() {
    if (!card || !trigger) return;
    const rect = trigger.getBoundingClientRect(),
      width = Math.min(340, window.innerWidth - 24);
    card.style.width = width + "px";
    const height = card.offsetHeight;
    let left = rect.left,
      top = rect.bottom + 8;
    if (top + height > window.innerHeight - 12) {
      if (rect.top - height - 8 >= 12) top = rect.top - height - 8;
      else {
        top = Math.max(
          12,
          Math.min(window.innerHeight - height - 12, rect.top),
        );
        if (rect.right + 12 + width <= window.innerWidth - 12)
          left = rect.right + 12;
        else if (rect.left - width - 12 >= 12) left = rect.left - width - 12;
      }
    }
    card.style.left =
      Math.max(12, Math.min(window.innerWidth - width - 12, left)) + "px";
    card.style.top = Math.max(12, top) + "px";
  }
  function draw() {
    if (!card || !key) return;
    const focusedAction = card.querySelector(":focus")?.dataset.personAction;
    const p = getProfile(key) || {},
      name = profileName(key, p);
    card.innerHTML = `<div class="hover-profile-header">${avatar(key, p, { large: true, zoom: true })}<div><strong data-user-content>${escapeHtml(name)}</strong><small>@<span data-user-content>${escapeHtml(p.name || name)}</span></small></div><button type="button" class="icon-button" data-card-close aria-label="Chiudi">${icon("close")}</button></div><p class="profile-bio" data-user-content>${escapeHtml((typeof p.about === "string" ? p.about : "").slice(0, 180))}</p><div class="hover-profile-actions">${key !== getIdentity() ? `<button type="button" data-person-action="follow" aria-pressed="${isFollowed(key)}">${icon("follow")}${isFollowed(key) ? "Non seguire più" : "Segui"}</button><button type="button" data-person-action="dm">${icon("messages")}Messaggio</button><button type="button" data-person-action="block" aria-pressed="${isBlocked(key)}">${icon("lock")}${isBlocked(key) ? "Sblocca" : "Blocca"}</button><button type="button" data-person-action="mute" aria-pressed="${isMuted(key)}">${icon("mute")}${isMuted(key) ? "Riattiva" : "Silenzia"}</button>` : ""}</div>`;
    card.querySelector("[data-card-close]").onclick = () => {
      const t = trigger;
      close();
      t?.focus();
    };
    card.querySelectorAll("[data-person-action]").forEach(
      (b) =>
        (b.onclick = async () => {
          const person = key;
          await onAction(b.dataset.personAction, person);
          if (["profile", "dm", "block"].includes(b.dataset.personAction))
            close();
          else draw();
        }),
    );
    positionCard();
    if (focusedAction)
      card
        .querySelector(`[data-person-action="${focusedAction}"]`)
        ?.focus({ preventScroll: true });
  }
  async function show(button) {
    clearTimeout(closeTimer);
    const next = button.dataset.avatarKey;
    if (card && key === next) return;
    close();
    key = next;
    trigger = button;
    card = document.createElement("section");
    card.className = "profile-hovercard";
    card.id = "outkast-profile-card";
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-controls", card.id);
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Azioni del profilo");
    document.body.append(card);
    draw();
    positionCard();
    card.onpointerenter = () => clearTimeout(closeTimer);
    card.onpointerleave = later;
    card.onfocusout = later;
    const captured = key;
    await requestProfile(key);
    if (key === captured) draw();
  }
  document.addEventListener("pointerover", (e) => {
    const b = e.target.closest("[data-avatar-key]");
    if (b && e.pointerType !== "touch") show(b);
  });
  document.addEventListener("pointerout", (e) => {
    if (
      e.target.closest("[data-avatar-key]") &&
      !card?.contains(e.relatedTarget)
    )
      later();
  });
  document.addEventListener("focusin", (e) => {
    const b = e.target.closest("[data-avatar-key]");
    if (b) show(b);
    else if (!card?.contains(e.target)) later();
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-avatar-key]");
    if (b) { const person = b.dataset.avatarKey; close(); onAction("profile", person); }
    else if (card && !card.contains(e.target)) close();
  });
  document.addEventListener("keydown", (e) => {
    if (
      e.key === "ArrowDown" &&
      e.target.closest("[data-avatar-key]") &&
      card
    ) {
      e.preventDefault();
      card.querySelector("[data-person-action]")?.focus();
      return;
    }
    if (e.key === "Escape" && card) {
      const t = trigger;
      close();
      t?.focus({ preventScroll: true });
      close();
    }
  });
  document.addEventListener(
    "error",
    (e) => {
      if (e.target.matches?.("[data-avatar-image]")) e.target.hidden = true;
    },
    true,
  );
  window.addEventListener(
    "scroll",
    (event) => {
      if (card?.contains(event.target)) return;
      if (card && !card.contains(document.activeElement)) {
        if (trigger?.matches(":hover") || card.matches(":hover"))
          positionCard();
        else close();
      }
    },
    true,
  );
  return { close, refresh: draw };
}
