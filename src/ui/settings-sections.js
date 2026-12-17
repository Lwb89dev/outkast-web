// Settings sections built on the validated preference schema (services/settings-schema.js).
// Every control goes through saveSetting(), so values are sanitized in one place.
import { getPreferences, DEFAULT_PREFERENCES } from "../services/preferences.js";
import {
  saveSetting,
  resetPreferences,
  saveCustomFeed,
  removeCustomFeed,
  clearOfflineShell,
  publicDiagnostics,
} from "../services/settings-schema.js";
import { appearanceMarkup, bindAppearance } from "./appearance.js";
import { escapeHtml as esc } from "../lib/content.js";
import { LANGUAGES, languageControl } from "../i18n/index.js";
import { icon } from "./icons.js";

const el = (html) => {
  const template = document.createElement("template");
  template.innerHTML = html.trim();
  return template.content.firstElementChild;
};
const panel = (title, description, body = "") =>
  `<section class="panel settings-card"><h3>${title}</h3>${description ? `<p class="settings-hint">${description}</p>` : ""}${body}</section>`;
const toggle = (id, title, description, checked, disabled = false) =>
  `<label class="switch-row" for="${id}"><span class="switch-copy"><strong>${title}</strong>${description ? `<small>${description}</small>` : ""}</span><input id="${id}" class="switch" type="checkbox" role="switch" ${checked ? "checked" : ""} ${disabled ? "disabled" : ""}></label>`;
const segmented = (name, value, options) =>
  `<div class="choice-row" role="radiogroup" data-setting="${name}">${options
    .map(([v, label]) => `<button type="button" role="radio" data-value="${esc(String(v))}" aria-checked="${String(v) === String(value)}">${label}</button>`)
    .join("")}</div>`;
function bindSegmented(root, onChange) {
  root.querySelectorAll("[data-setting]").forEach((group) => {
    group.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-value]");
      if (!button) return;
      onChange(group.dataset.setting, button.dataset.value);
      group.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b === button)));
    });
    group.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      const buttons = [...group.querySelectorAll("button")];
      const next = buttons[(buttons.indexOf(document.activeElement) + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length];
      next?.focus();
      next?.click();
      event.preventDefault();
    });
  });
}
const save = (message, key, value) => {
  try {
    saveSetting(key, value);
  } catch (error) {
    message(error.message);
  }
};

// --- Aspetto ---------------------------------------------------------------------------------------
const BADGE_PRESETS = [
  ["#FF6338", "Brace"],
  ["#1d9bf0", "Azzurro"],
  ["#22c55e", "Verde"],
  ["#a855f7", "Viola"],
  ["#f5b301", "Oro"],
  ["#ec4899", "Rosa"],
  ["#14b8a6", "Turchese"],
  ["#f4f4f5", "Bianco"],
];
export function appearanceSection({ message }) {
  const prefs = getPreferences();
  const root = el(`<div class="settings-stack"></div>`);
  root.append(el(appearanceMarkup()));
  root.append(
    el(
      panel(
        "Dimensione del testo",
        "Vale per note e articoli. Navigazione e pulsanti restano uguali, così il layout non si sposta; usa lo zoom del browser per ingrandire tutto.",
        segmented("textSize", prefs.textSize, [[16, "Piccola"], [20, "Media"], [0, "Normale"], [28, "Grande"], [32, "Molto grande"]]),
      ),
    ),
  );
  const badge = el(
    panel(
      "Badge identità verificata",
      "Compare accanto al nome dopo la verifica NIP-05 dell’identificativo. Scegli i colori che ti rappresentano: la scelta resta in questo browser.",
      `<div class="badge-preview" aria-live="polite"><span class="badge-name">Il tuo nome</span><span class="nip05-badge" role="img" aria-label="Anteprima del badge"><svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="m3 8 3 3 7-7" fill="none" stroke="currentColor" stroke-width="2.5"/></svg></span></div>
      <div class="swatches" role="group" aria-label="Colori predefiniti">${BADGE_PRESETS.map(([hex, name]) => `<button type="button" class="swatch" data-color="${hex}" aria-label="${name}" title="${name}"></button>`).join("")}</div>
      ${toggle("badge-gradient", "Sfumatura", "Mescola due colori nel badge.", prefs.badgeMode === "gradient")}
      <div class="color-row"><label>${prefs.badgeMode === "gradient" ? "Da" : "Colore"}<input id="badge-a" type="color" value="${prefs.badgeColor}"></label><label id="badge-b-label" ${prefs.badgeMode === "gradient" ? "" : "hidden"}>A<input id="badge-b" type="color" value="${prefs.badgeColorB}"></label><button type="button" id="badge-reset" class="text-button">Ripristina</button></div>`,
    ),
  );
  root.append(badge);
  root.append(el(panel("Lingua dell’interfaccia", "", `<div class="settings-form">${languageControl()}</div>`)));

  bindAppearance(root);
  bindSegmented(root, (name, value) => {
    if (name === "textSize") save(message, "textSize", Number(value));
  });
  const paint = () => {
    const current = getPreferences();
    const gradient = current.badgeMode === "gradient";
    badge.querySelector("#badge-gradient").checked = gradient;
    badge.querySelector("#badge-a").value = current.badgeColor;
    badge.querySelector("#badge-b").value = current.badgeColorB;
    badge.querySelector("#badge-b-label").hidden = !gradient;
    badge.querySelector("#badge-a").parentElement.firstChild.textContent = gradient ? "Da" : "Colore";
  };
  badge.querySelectorAll(".swatch").forEach((button) => {
    // CSP forbids inline style attributes; custom properties are set through the CSSOM.
    button.style.setProperty("--swatch", button.dataset.color);
    button.addEventListener("click", () => {
      save(message, "badgeColor", button.dataset.color);
      paint();
    });
  });
  badge.querySelector("#badge-gradient").addEventListener("change", (e) => {
    save(message, "badgeMode", e.target.checked ? "gradient" : "solid");
    paint();
  });
  badge.querySelector("#badge-a").addEventListener("input", (e) => save(message, "badgeColor", e.target.value));
  badge.querySelector("#badge-b").addEventListener("input", (e) => save(message, "badgeColorB", e.target.value));
  badge.querySelector("#badge-reset").addEventListener("click", () => {
    save(message, "badgeMode", DEFAULT_PREFERENCES.badgeMode);
    save(message, "badgeColor", DEFAULT_PREFERENCES.badgeColor);
    save(message, "badgeColorB", DEFAULT_PREFERENCES.badgeColorB);
    paint();
  });
  return root;
}

// --- Filtri --------------------------------------------------------------------------------------------
export function filtersSection({ message }) {
  const prefs = getPreferences();
  const root = el(`<div class="settings-stack"></div>`);
  const lines = (value) => value.join("\n");
  const termsPanel = (key, title, description, value, placeholder) =>
    el(
      panel(
        title,
        description,
        `<div class="settings-form"><textarea id="pref-${key}" rows="3" placeholder="${placeholder}" aria-label="${title}">${esc(lines(value))}</textarea><div class="inline-actions"><button type="button" class="primary" data-save="${key}">Salva</button><small id="pref-${key}-count" role="status"></small></div></div>`,
      ),
    );
  const tags = termsPanel("mutedTags", "Hashtag silenziati", "Le note con questi hashtag spariscono da feed, conversazioni e ricerche. Uno per riga, senza #.", prefs.mutedTags, "spoiler\nmeteo");
  const words = termsPanel("mutedWords", "Parole silenziate", "Le note che contengono queste parole o frasi vengono nascoste. Non distingue maiuscole e minuscole; «arte» nasconde anche «parte»: usa parole intere se vuoi essere preciso.", prefs.mutedWords, "parola\nfrase intera");
  for (const [section, key] of [[tags, "mutedTags"], [words, "mutedWords"]]) {
    section.querySelector(`[data-save="${key}"]`).addEventListener("click", () => {
      const raw = section.querySelector("textarea").value;
      save(message, key, raw);
      const stored = getPreferences()[key];
      section.querySelector("textarea").value = lines(stored);
      section.querySelector("small").textContent = stored.length ? `${stored.length} voci attive` : "Nessun filtro attivo";
    });
  }
  const nsfw = el(
    panel(
      "Contenuti sensibili",
      "Chi pubblica può segnarli con #nsfw o con l’avviso di contenuto di Nostr (NIP-36). Il segno è dell’autore: OUTKAST non analizza le immagini.",
      segmented("nsfw", prefs.nsfw, [["blur", "Sfocati"], ["hide", "Nascosti"], ["show", "Visibili"]]),
    ),
  );
  const languages = el(
    panel(
      "Lingua degli articoli",
      "Mostra solo gli articoli dichiarati in questa lingua. Gli articoli senza lingua dichiarata compaiono con «Tutte».",
      `<div class="settings-form"><select id="pref-articleLanguage" aria-label="Lingua degli articoli"><option value="all">Tutte</option>${Object.entries(LANGUAGES).map(([code, name]) => `<option value="${code}" ${prefs.articleLanguage === code ? "selected" : ""}>${name}</option>`).join("")}</select></div>`,
    ),
  );
  languages.querySelector("select").addEventListener("change", (e) => save(message, "articleLanguage", e.target.value));
  root.append(tags, words, nsfw, languages);
  bindSegmented(root, (name, value) => save(message, name, value));
  return root;
}

// --- Preferenze ---------------------------------------------------------------------------------------
export function preferencesSection({ message, onChange = () => {} }) {
  const prefs = getPreferences();
  const root = el(`<div class="settings-stack"></div>`);
  const notifications = el(
    panel(
      "Notifiche",
      "",
      toggle("pref-groupNotifications", "Raggruppa le notifiche", "Reazioni, repost e zap sulla stessa nota diventano una sola riga.", prefs.groupNotifications) +
        toggle("pref-threadMentions", "Risposte nelle conversazioni in cui sei menzionato", "Ricevi notifica anche se la risposta non cita direttamente te.", prefs.threadMentions),
    ),
  );
  for (const key of ["groupNotifications", "threadMentions"])
    notifications.querySelector("#pref-" + key).addEventListener("change", (e) => {
      save(message, key, e.target.checked);
      onChange(key);
    });
  const bookmarks = el(
    panel(
      "Segnalibri",
      "Una lista di segnalibri è un evento Nostr standard. Pubblica è visibile a tutti e interoperabile; Privata è cifrata con la tua chiave e illeggibile per relay e altri client; Locale resta solo in questo browser.",
      segmented("bookmarksVisibility", prefs.bookmarksVisibility, [["local", "Locale"], ["private", "Privata"], ["public", "Pubblica"]]) +
        `<p class="settings-hint">Vale per i nuovi segnalibri. Le liste già pubblicate non cambiano visibilità da sole.</p>`,
    ),
  );
  const zaps = el(
    panel(
      "Zap",
      "Importo proposto per primo e scorciatoie nel dialogo di invio, in sat.",
      `<div class="settings-form"><label>Importo predefinito<input id="pref-zapAmount" type="number" min="1" max="1000000" step="1" inputmode="numeric" value="${prefs.zapAmount}"></label><label>Importi rapidi<input id="pref-zapPresets" type="text" inputmode="numeric" value="${esc(prefs.zapPresets.join(", "))}" placeholder="21, 100, 500, 1000"></label><div class="inline-actions"><button type="button" class="primary" id="save-zaps">Salva</button></div></div>`,
    ),
  );
  zaps.querySelector("#save-zaps").addEventListener("click", () => {
    save(message, "zapAmount", Number(zaps.querySelector("#pref-zapAmount").value));
    save(message, "zapPresets", zaps.querySelector("#pref-zapPresets").value);
    const current = getPreferences();
    zaps.querySelector("#pref-zapAmount").value = current.zapAmount;
    zaps.querySelector("#pref-zapPresets").value = current.zapPresets.join(", ");
    message("Preferenze zap salvate.");
  });
  const feeds = el(
    panel(
      "Feed personalizzati",
      "Ricerche salvate che puoi riaprire dalla ricerca avanzata. Non aggiungono relay: leggono dai tuoi.",
      `<ul class="saved-feeds" id="saved-feeds"></ul><form class="settings-form" id="feed-form"><label>Nome<input name="name" maxlength="60" required></label><label>Ricerca<input name="query" maxlength="500" required placeholder="#nostr min_faves:5 -from:spam"></label><div class="inline-actions"><button class="primary">Aggiungi feed</button></div></form>`,
    ),
  );
  const paintFeeds = () => {
    const list = feeds.querySelector("#saved-feeds");
    list.replaceChildren(
      ...getPreferences().customFeeds.map((feed) => {
        const li = document.createElement("li");
        const copy = document.createElement("span");
        const name = document.createElement("strong");
        name.textContent = feed.name;
        const query = document.createElement("small");
        query.textContent = feed.query;
        copy.append(name, query);
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "icon-button";
        remove.setAttribute("aria-label", "Rimuovi feed " + feed.name);
        remove.innerHTML = icon("delete", 18);
        remove.addEventListener("click", () => {
          removeCustomFeed(feed.name);
          paintFeeds();
        });
        li.append(copy, remove);
        return li;
      }),
    );
    if (!list.children.length) list.innerHTML = '<li class="settings-hint">Nessun feed salvato.</li>';
  };
  feeds.querySelector("#feed-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const data = new FormData(e.target);
    try {
      saveCustomFeed(data.get("name"), data.get("query"));
      e.target.reset();
      paintFeeds();
    } catch (error) {
      message(error.message);
    }
  });
  paintFeeds();
  root.append(notifications, bookmarks, zaps, feeds);
  bindSegmented(root, (name, value) => save(message, name, value));
  return root;
}

// --- Privacy ----------------------------------------------------------------------------------------------
export function privacySection({ message, privacy, onClearProfiles }) {
  const prefs = getPreferences();
  const root = el(`<div class="settings-stack"></div>`);
  const connections = el(
    panel(
      "Connessioni esterne",
      "Le immagini vengono caricate automaticamente dai server che le ospitano: quei server vedono il tuo indirizzo IP. Qui scegli cosa può contattare OUTKAST.",
      toggle("privacy-media", "Carica le immagini delle note", "Foto, video e audio allegati alle note, direttamente dai server che li ospitano. Disattivato, restano semplici link.", privacy.enabled("media")) +
        toggle("privacy-avatars", "Carica le immagini dei profili", "Foto profilo e copertine dai server degli autori.", privacy.enabled("avatars")) +
        toggle("privacy-zaps", "Verifica gli zap contattando i provider Lightning", "Gli zap non verificati non vengono conteggiati. Puoi verificare una nota dal suo menu.", privacy.enabled("zap-verification")) +
        toggle("pref-nip05Verification", "Verifica automaticamente gli identificativi NIP-05", "Contatta il dominio dell’identificativo per mostrare il badge.", prefs.nip05Verification) +
        toggle("pref-followerIndex", "Conteggio follower tramite Nostrich", "Attivo per impostazione predefinita. Il server OUTKAST interroga l’indice pubblico di Nostrich: trasmette solo la chiave pubblica del profilo consultato. Nostrich vede l’IP del server OUTKAST, senza ricevere direttamente il tuo IP. Se disattivato o non disponibile, il conteggio usa automaticamente i relay selezionati.", prefs.followerIndex),
    ),
  );
  connections.querySelector("#privacy-media").addEventListener("change", (e) => privacy.set("media", e.target.checked));
  connections.querySelector("#privacy-avatars").addEventListener("change", (e) => privacy.set("avatars", e.target.checked));
  connections.querySelector("#privacy-zaps").addEventListener("change", (e) => privacy.set("zap-verification", e.target.checked));
  connections.querySelector("#pref-nip05Verification").addEventListener("change", (e) => save(message, "nip05Verification", e.target.checked));
  connections.querySelector("#pref-followerIndex").addEventListener("change", (e) => save(message, "followerIndex", e.target.checked));
  const data = el(
    panel(
      "Dati su questo dispositivo",
      "Tutto resta nel browser. Pulire non tocca le tue chiavi né i tuoi eventi sui relay.",
      `<div class="inline-actions"><button type="button" id="clear-profiles">Pulisci profili in cache</button><button type="button" id="clear-shell">Pulisci cache offline</button></div><small id="data-status" role="status"></small>`,
    ),
  );
  data.querySelector("#clear-profiles").addEventListener("click", () => {
    onClearProfiles();
    data.querySelector("#data-status").textContent = "Profili in cache rimossi.";
  });
  data.querySelector("#clear-shell").addEventListener("click", async () => {
    const removed = await clearOfflineShell();
    data.querySelector("#data-status").textContent = removed ? "Cache offline rimossa: verrà ricreata alla prossima visita." : "Nessuna cache offline da rimuovere.";
  });
  root.append(connections, data);
  return root;
}

// --- Console ------------------------------------------------------------------------------------------------
export function consoleSection({ message, diagnostics }) {
  const prefs = getPreferences();
  const root = el(`<div class="settings-stack"></div>`);
  const box = el(
    panel(
      "Diagnostica locale",
      "Mostra solo conteggi (eventi in memoria, profili, relay collegati). Non esporta mai note, messaggi, chiavi o impostazioni.",
      toggle("pref-developerMode", "Mostra la diagnostica", "", prefs.developerMode) + `<dl class="diagnostics" id="diagnostics" ${prefs.developerMode ? "" : "hidden"}></dl><div class="inline-actions"><button type="button" id="refresh-diagnostics" ${prefs.developerMode ? "" : "hidden"}>Aggiorna</button></div>`,
    ),
  );
  const paint = () => {
    const dl = box.querySelector("#diagnostics");
    const d = publicDiagnostics(diagnostics());
    const labels = { events: "Eventi in memoria", profiles: "Profili", notes: "Note nel feed", relayConnections: "Relay configurati", connectedRelays: "Relay collegati", online: "Online" };
    dl.replaceChildren(
      ...Object.entries(labels).flatMap(([key, label]) => {
        const dt = document.createElement("dt");
        dt.textContent = label;
        const dd = document.createElement("dd");
        dd.textContent = d[key] === true ? "Sì" : d[key] === false ? "No" : String(d[key] ?? "—");
        return [dt, dd];
      }),
    );
  };
  box.querySelector("#pref-developerMode").addEventListener("change", (e) => {
    save(message, "developerMode", e.target.checked);
    box.querySelector("#diagnostics").hidden = !e.target.checked;
    box.querySelector("#refresh-diagnostics").hidden = !e.target.checked;
    if (e.target.checked) paint();
  });
  box.querySelector("#refresh-diagnostics").addEventListener("click", paint);
  if (prefs.developerMode) paint();
  const reset = el(
    panel(
      "Ripristina",
      "Riporta aspetto del testo, filtri, zap, feed salvati e badge ai valori iniziali. Non tocca identità, relay o liste.",
      `<div class="inline-actions"><button type="button" class="danger" id="reset-preferences">Ripristina le preferenze</button></div>`,
    ),
  );
  reset.querySelector("#reset-preferences").addEventListener("click", () => {
    resetPreferences();
    message("Preferenze ripristinate.");
    root.dispatchEvent(new CustomEvent("settings-reset", { bubbles: true }));
  });
  root.append(box, reset);
  return root;
}

// --- Relay e media ----------------------------------------------------------------------------------------
export function mediaSection({ message }) {
  const prefs = getPreferences();
  const root = el(`<div class="settings-stack"></div>`);
  const servers = el(
    panel(
      "Server Blossom",
      "Dove vengono caricati foto, video e audio che alleghi alle note. Il file è pubblico sul server scelto e le foto vengono caricate così come sono, con i loro metadati (posizione compresa). Ogni profilo parte con un server già impostato, così puoi incollare un’immagine in una nota e pubblicarla subito. Un indirizzo HTTPS per riga (massimo 4): il primo è quello usato; se non risponde, OUTKAST prova gli altri e poi quelli predefiniti. Svuotando la lista tornano i predefiniti.",
      `<div class="settings-form"><textarea id="pref-mediaServers" rows="3" placeholder="https://blossom.example/" aria-label="Server Blossom">${esc(prefs.mediaServers.join("\n"))}</textarea><div class="inline-actions"><button type="button" class="primary" id="save-media">Salva</button><small id="media-status" role="status"></small></div></div>`,
    ),
  );
  servers.querySelector("#save-media").addEventListener("click", () => {
    const area = servers.querySelector("textarea");
    save(message, "mediaServers", area.value);
    const stored = getPreferences().mediaServers;
    const given = area.value.split(/[\s,]+/).filter(Boolean).length;
    area.value = stored.join("\n");
    servers.querySelector("#media-status").textContent =
      !given ? "Lista vuota: sono tornati i server predefiniti." : stored.length < given ? `${stored.length} salvati: gli altri non erano indirizzi HTTPS pubblici validi.` : `${stored.length} server salvati.`;
  });
  const relays = el(
    panel(
      "Relay",
      "I relay sono i server da cui leggi e su cui pubblichi. Sono gestiti nella pagina dedicata.",
      `<div class="inline-actions"><button type="button" data-go="relays">Gestisci i relay</button></div>`,
    ),
  );
  root.append(servers, relays);
  return root;
}
