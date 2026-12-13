import * as nip19 from "nostr-tools/nip19";
import { escapeHtml as esc, excerptOf } from "../lib/content.js";
import { routeHash } from "../lib/routes.js";
import { profileName } from "../services/profiles.js";
import { avatar } from "./profile-card.js";
import { icon } from "./icons.js";
import { translate } from "../i18n/index.js";
import { isSensitive } from "../lib/sensitive.js";
import { getPreferences } from "../services/preferences.js";

export const noteLink = (note, base = location.href) => new URL(routeHash("thread", note.id), base).href;
export const noteReference = (note) => "nostr:" + nip19.neventEncode({ id: note.id, author: note.pubkey });

export function createShareMenu({ getIdentity, getProfile, getPeople, resolvePerson, chats, message, onSent }) {
  let menu = null, trigger = null, dialog = null;
  function close({ focus = true } = {}) {
    menu?.remove(); menu = null;
    trigger?.setAttribute("aria-expanded", "false");
    if (focus && trigger?.isConnected) trigger.focus({ preventScroll: true });
    trigger = null;
  }
  function place() {
    if (!menu || !trigger?.isConnected) return close({ focus: false });
    const rect = trigger.getBoundingClientRect();
    menu.style.left = Math.max(12, Math.min(innerWidth - menu.offsetWidth - 12, rect.right - menu.offsetWidth)) + "px";
    menu.style.top = Math.max(12, rect.bottom + menu.offsetHeight + 8 < innerHeight ? rect.bottom + 8 : rect.top - menu.offsetHeight - 8) + "px";
  }
  function forward(note) {
    if (!getIdentity()) return message("Connetti la tua identità.");
    dialog?.close();
    const owner = getIdentity(), reference = noteReference(note);
    const preview = isSensitive(note) && getPreferences().nsfw !== "show" ? "Nota con contenuto sensibile." : excerptOf(note.content, 180) || "Nota con allegati";
    let peer = null, retryJob = null;
    const node = document.createElement("dialog");
    dialog = node;
    node.className = "share-dialog";
    node.setAttribute("aria-labelledby", "share-title");
    node.innerHTML = `<h3 id="share-title">Inoltra in chat</h3><p class="share-note" data-user-content>${esc(preview)}</p><form class="share-form"><label>Destinatario<input name="person" type="search" required autocomplete="off" placeholder="Cerca una persona o inserisci la sua identità"></label><div class="share-people" aria-label="Persone"></div><p class="share-status" role="status"></p><div class="share-buttons"><button type="button" data-share-cancel>Annulla</button><button type="submit" class="primary">Inoltra</button></div></form>`;
    document.body.append(node);
    const form = node.querySelector("form"), input = form.elements.person, status = node.querySelector(".share-status");
    const people = getPeople().slice(0, 100);
    function draw() {
      const query = input.value.toLowerCase();
      const rows = people.filter((key) => !query || profileName(key, getProfile(key)).toLowerCase().includes(query)).slice(0, 20);
      const list = node.querySelector(".share-people");
      list.innerHTML = rows.map((key) => `<button type="button" class="connection-person" data-share-person="${key}" aria-pressed="${peer === key}">${avatar(key, getProfile(key), { interactive: false })}<span data-user-content>${esc(profileName(key, getProfile(key)))}</span>${peer === key ? icon("check") : ""}</button>`).join("");
      list.querySelectorAll("[data-share-person]").forEach((button) => button.onclick = () => {
        peer = button.dataset.sharePerson; retryJob = null;
        input.value = profileName(peer, getProfile(peer)); draw();
      });
    }
    input.oninput = () => { peer = null; retryJob = null; draw(); };
    node.querySelector("[data-share-cancel]").onclick = () => node.close();
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (form.dataset.busy) return;
      form.dataset.busy = "true";
      const submit = form.querySelector('[type="submit"]'); submit.disabled = true;
      input.disabled = true;
      form.querySelectorAll("[data-share-person]").forEach((button) => button.disabled = true);
      let recipient;
      try {
        recipient = peer || await resolvePerson(input.value.trim());
        if (owner !== getIdentity() || !node.isConnected || !node.open) throw new Error("Sessione cambiata.");
        if (retryJob) await chats.retry(retryJob);
        else await chats.send(recipient, reference);
        if (owner !== getIdentity()) return;
        node.close(); message("Nota inoltrata."); onSent(recipient);
      } catch (error) {
        if (!node.isConnected) return;
        // Reuse the failed gift wraps rather than creating duplicate messages on retry.
        retryJob = [...chats.outbox.values()].find((job) => job.owner === owner && job.recipient === recipient && job.rumor.content === reference && job.status === "failed")?.id || null;
        if (recipient) peer = recipient;
        status.textContent = translate(error.message);
      } finally {
        delete form.dataset.busy; submit.disabled = false; input.disabled = false; draw();
      }
    };
    node.addEventListener("close", () => { node.remove(); if (dialog === node) dialog = null; });
    draw(); node.showModal(); input.focus();
  }
  document.addEventListener("click", (event) => {
    if (menu && !menu.contains(event.target) && !trigger?.contains(event.target)) close({ focus: false });
  });
  document.addEventListener("keydown", (event) => {
    if (!menu) return;
    if (event.key === "Escape") { event.preventDefault(); close(); }
    if (event.key === "Tab") close({ focus: false });
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault(); const buttons = [...menu.querySelectorAll("button")];
      const index = buttons.indexOf(document.activeElement);
      buttons[event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    }
  });
  window.addEventListener("resize", () => menu && place());
  window.addEventListener("scroll", () => menu && place(), { passive: true });
  return {
    open(button, note) {
      if (menu && trigger === button) return close();
      close({ focus: false }); trigger = button;
      trigger.setAttribute("aria-expanded", "true");
      menu = document.createElement("div"); menu.className = "share-menu float";
      menu.setAttribute("role", "menu"); menu.setAttribute("aria-label", translate("Condividi nota"));
      menu.innerHTML = `<button type="button" role="menuitem" data-forward>${icon("send")}Inoltra in chat</button><button type="button" role="menuitem" data-copy-link>${icon("link")}Copia link alla nota</button>`;
      menu.querySelector("[data-forward]").onclick = () => { close(); forward(note); };
      menu.querySelector("[data-copy-link]").onclick = async () => {
        try { await navigator.clipboard.writeText(noteLink(note)); close(); message("Link della nota copiato."); }
        catch { message("Copia non disponibile in questo browser."); }
      };
      document.body.append(menu); place(); menu.querySelector("button").focus();
    },
    close,
  };
}
