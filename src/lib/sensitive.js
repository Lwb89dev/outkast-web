import { getPreferences } from "../services/preferences.js";
export function isSensitive(event) {
  return !!event?.tags?.some((t) => t[0] === "content-warning" || (t[0] === "t" && /^(nsfw|sensitive|adult)$/i.test(t[1] || "")));
}
export function sensitiveContent(markup, event) {
  if (!isSensitive(event) || getPreferences().nsfw === "show") return markup;
  if (getPreferences().nsfw === "hide") return '<span class="sensitive-hidden">Contenuto sensibile nascosto dalle tue impostazioni.</span>';
  return `<span class="sensitive-media"><span class="sensitive-content" aria-hidden="true" inert>${markup}</span><button type="button" class="sensitive-reveal" data-reveal-sensitive aria-expanded="false">Contenuto NSFW o sensibile · Mostra</button></span>`;
}
export function initSensitiveContent() {
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-reveal-sensitive]");
    if (!button) return;
    const panel = button.closest(".sensitive-media"), content = panel.querySelector(".sensitive-content");
    panel.dataset.revealed = "true"; content.inert = false; content.removeAttribute("aria-hidden");
    button.setAttribute("aria-expanded", "true"); button.hidden = true;
    content.tabIndex = -1; content.focus({ preventScroll: true });
  });
}
