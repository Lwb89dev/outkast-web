import {
  emptyDraft,
  readDraft,
  buildNote,
  draftStorageKey,
  isEmptyDraft,
  emptyPoll,
  MAX_ATTACHMENTS,
  MAX_POLL_OPTIONS,
} from "../services/drafts.js";
import { uploadMediaAnywhere, blossomServerList, uploadTypeOf } from "../services/blossom.js";
import { AUDIO_EXTENSIONS } from "../lib/media-urls.js";
import { getPreferences } from "../services/preferences.js";
import { icon } from "../ui/icons.js";
import { escapeHtml as esc } from "../lib/content.js";

const MEDIA_ACCEPT =
  "image/jpeg,image/png,image/gif,image/webp,image/avif,video/mp4,video/webm,audio/*," +
  // Some system pickers only offer a file whose extension is listed, when the OS has no MIME type for it.
  Object.keys(AUDIO_EXTENSIONS).map((ext) => "." + ext).join(",");
const pad = (n) => String(n).padStart(2, "0");
// <input type="datetime-local"> speaks local time without a zone: "2026-12-12T20:30".
export const toLocalInput = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromLocalInput = (value) => {
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
};
const whenLabel = (ms) =>
  new Date(ms).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function createComposer({
  getIdentity,
  getSigner,
  message,
  onPublish,
  getProfileName = () => "Utente Nostr",
  getRelays = () => [],
  getEmojiLibrary = async () => null,
  scheduled = { list: () => [], remove() {}, publishNow() {} },
  gifSearch = null,
  // "Long form" hands what is typed so far to the article editor; the composer itself keeps its draft.
  onLongForm = null,
  onReplyChange = () => {},
  container = document,
  idPrefix = "",
  storage = localStorage,
}) {
  let emojiMod = null,
    emojiHost = null,
    emojiBrowser = null,
    gifMod = null,
    gifClient = gifSearch;
  const loadEmoji = () => (emojiMod ??= import("../ui/emoji-browser.js"));
  const loadGif = () => (gifMod ??= import("../services/gif-search.js"));
  let owner = getIdentity(),
    context = null,
    revision = 0,
    epoch = 0,
    busy = false,
    uploading = false,
    uploadStatus = "",
    uploadController,
    persisted = true,
    tool = "",
    stopOutside = () => {};
  const loaded = new Map();
  const keyOf = (ctx = context) => draftStorageKey(owner, ctx);
  const load = () => {
    const key = keyOf();
    if (!loaded.has(key)) loaded.set(key, readDraft(storage, owner, context));
    return loaded.get(key);
  };
  let draft = load();
  const selectorFor = (selector) => selector.replace(/#([\w-]+)/g, (_, id) => "#" + idPrefix + id);
  const $ = (selector) => container.querySelector(selectorFor(selector));
  function namespace(root) {
    if (!idPrefix) return;
    for (const node of root.querySelectorAll("[id],[for],[aria-controls]"))
      for (const attribute of ["id", "for", "aria-controls"])
        if (node.hasAttribute(attribute)) node.setAttribute(attribute, idPrefix + node.getAttribute(attribute));
  }

  function persist(target, key) {
    loaded.set(key, target);
    try {
      if (isEmptyDraft(target)) storage.removeItem(key);
      else storage.setItem(key, JSON.stringify(target));
      persisted = true;
    } catch {
      persisted = false;
      message("Spazio locale non disponibile: la bozza resta solo in memoria.");
    }
  }
  function save() {
    revision++;
    persist(draft, keyOf());
    updateDraftStatus();
  }
  function updateDraftStatus() {
    const status = $("#draft-status");
    if (status)
      status.textContent =
        draft.text || draft.reply || draft.quote || draft.attachments.length || draft.poll
          ? persisted ? "Bozza salvata" : "Bozza in memoria"
          : "Bozza locale";
  }

  // --- the writing surface -------------------------------------------------------------------
  function insertText(value, { ownLine = false } = {}) {
    const input = $("#note");
    if (!input) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const before = input.value.slice(0, start);
    const lead = ownLine && before && !before.endsWith("\n") ? "\n" : "";
    input.setRangeText(lead + value + (ownLine ? "\n" : ""), start, end, "end");
    draft.text = input.value;
    save();
  }
  function appendLine(target, text) {
    target.text += (target.text && !target.text.endsWith("\n") ? "\n" : "") + text;
  }

  // --- attachments: Blossom upload, paste and drop --------------------------------------------
  async function addFiles(list) {
    const files = [...list];
    if (!files.length) return;
    if (!getIdentity()) return message("Connetti la tua identità prima di caricare file.");
    if (uploading || busy) return message("Aspetta la fine dell’operazione in corso.");
    if (draft.attachments.length + files.length > MAX_ATTACHMENTS)
      return message("Puoi allegare al massimo 8 file a una nota."); // keep in step with MAX_ATTACHMENTS
    const identity = getIdentity(),
      capturedOwner = owner,
      capturedEpoch = epoch,
      target = draft,
      key = keyOf(),
      servers = blossomServerList(getPreferences().mediaServers);
    const current = () => capturedEpoch === epoch && capturedOwner === owner && identity === getIdentity();
    uploading = true;
    uploadController = new AbortController();
    let done = 0;
    try {
      for (const file of files) {
        uploadStatus = files.length > 1 ? `Caricamento ${done + 1} di ${files.length}…` : "Caricamento in corso…";
        refresh();
        const media = await uploadMediaAnywhere({
          file,
          servers,
          identity,
          signEvent: (event) => getSigner().signEvent(event),
          isCurrent: current,
          signal: uploadController.signal,
        });
        target.attachments.push(media);
        appendLine(target, media.url);
        persist(target, key);
        if (target === draft) {
          const input = $("#note");
          if (input) input.value = draft.text;
        }
        done++;
        refresh();
      }
      message(done > 1 ? `${done} file caricati e aggiunti alla bozza.` : "File caricato e aggiunto alla bozza.");
    } catch (err) {
      message(err.name === "AbortError" ? "Upload annullato." : err.message);
    } finally {
      if (capturedEpoch === epoch && capturedOwner === owner) {
        uploading = false;
        uploadStatus = "";
        refresh();
      }
    }
  }
  function removeAttachment(url) {
    draft.attachments = draft.attachments.filter((a) => a.url !== url);
    draft.text = draft.text.split("\n").filter((line) => line.trim() !== url).join("\n").replace(url, "").replace(/\n{3,}/g, "\n\n");
    save();
    refresh();
  }
  const fileKind = (type = "") => (type.startsWith("video/") ? "Video" : type.startsWith("audio/") ? "Audio" : "Foto");

  // --- popovers: emoji, GIF, schedule ---------------------------------------------------------
  function closeTool({ focus = false } = {}) {
    const previous = tool;
    tool = "";
    gifController?.abort();
    const pop = $("#composer-popover");
    if (pop) {
      pop.hidden = true;
      pop.replaceChildren();
    }
    $("#composer-tools")?.querySelectorAll("[data-tool][aria-expanded]").forEach((b) => b.setAttribute("aria-expanded", "false"));
    if (focus && previous) $(`#composer-tools [data-tool="${previous}"]`)?.focus();
  }
  function openTool(name) {
    if (tool === name) return closeTool({ focus: true });
    closeTool();
    tool = name;
    const pop = $("#composer-popover");
    if (!pop) return;
    pop.hidden = false;
    pop.dataset.tool = name;
    $(`#composer-tools [data-tool="${name}"]`)?.setAttribute("aria-expanded", "true");
    if (name === "emoji") renderEmoji(pop);
    if (name === "gif") renderGif(pop);
    if (name === "schedule") renderSchedule(pop);
  }

  async function renderEmoji(pop) {
    // The browser is built once and moved in and out of the popover, so its buttons and OUTKAST images are never
    // re-created (and never re-decoded) when the menu is reopened.
    if (!emojiHost) {
      const [{ mountEmojiBrowser }, { outkastPack }] = await Promise.all([loadEmoji(), import("../ui/outkast-emoji.js")]);
      if (!pop.isConnected || pop.hidden || pop.dataset.tool !== "emoji") return;
      if (!emojiHost) { // another opening may have mounted it while the modules were loading
        emojiHost = document.createElement("div");
        emojiHost.className = "emoji-browser-host";
        emojiBrowser = mountEmojiBrowser(emojiHost, { storage, onPick: (emoji) => { insertText(emoji); refresh(); },
          onCustomPick: (emoji) => {
            draft.emojis = [...(draft.emojis || []).filter((e) => e.shortcode !== emoji.shortcode), { shortcode: emoji.shortcode, url: emoji.url }];
            insertText(`:${emoji.shortcode}:`); refresh();
          },
          onInstall: async () => (await getEmojiLibrary()).installPack(outkastPack()),
        });
      }
    }
    pop.replaceChildren(emojiHost);
    emojiBrowser.refresh();
  }

  let gifController, gifTimer;
  async function renderGif(pop) {
    const { createGifSearch, GIF_TOPICS, GIF_SOURCES } = await loadGif();
    if (!pop.isConnected || pop.hidden || pop.dataset.tool !== "gif") return;
    if (!gifClient) gifClient = createGifSearch();
    pop.innerHTML = `<div class="gif-bar"><input type="search" id="gif-query" placeholder="Cerca una GIF" aria-label="Cerca una GIF" autocomplete="off" maxlength="200"></div><div class="gif-topics">${GIF_TOPICS.map((t) => `<button type="button" data-gif-topic="${esc(t)}">${esc(t)}</button>`).join("")}</div><div class="gif-grid" id="gif-grid" role="group" aria-label="Risultati GIF" aria-busy="true"></div><p class="gif-status" id="gif-status" role="status" aria-live="polite"></p><p class="gif-credit" id="gif-credit"></p>`;
    namespace(pop);
    const query = $("#gif-query");
    const run = async () => {
      gifController?.abort();
      gifController = new AbortController();
      const grid = $("#gif-grid"),
        status = $("#gif-status");
      grid.setAttribute("aria-busy", "true");
      status.textContent = "Ricerca in corso…";
      try {
        const { results, source } = await gifClient.search(query.value, { signal: gifController.signal });
        if (!grid.isConnected) return;
        const info = GIF_SOURCES[source];
        $("#gif-credit").innerHTML = `GIF da <a href="${info.url}" target="_blank" rel="noopener noreferrer">${esc(info.label)}</a> · la ricerca contatta ${esc(new URL(info.url).hostname)}.`;
        grid.innerHTML = results
          .map(
            (g, i) =>
              `<button type="button" class="gif-item" data-gif="${i}" aria-label="${esc(g.title || "GIF")}"><img src="${esc(g.thumb)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="${g.width}" height="${g.height}"></button>`,
          )
          .join("");
        grid.onclick = (event) => {
          const pick = event.target.closest("[data-gif]");
          if (!pick) return;
          insertText(results[Number(pick.dataset.gif)].url, { ownLine: true });
          closeTool();
          $("#note")?.focus();
        };
        status.textContent = results.length ? "" : "Nessuna GIF trovata.";
      } catch (error) {
        if (error?.name === "AbortError") return;
        status.textContent = "Le GIF non sono raggiungibili adesso. Riprova tra poco.";
      } finally {
        grid.setAttribute("aria-busy", "false");
      }
    };
    query.oninput = () => {
      clearTimeout(gifTimer);
      gifTimer = setTimeout(run, 350);
    };
    pop.onclick = (event) => {
      const topic = event.target.closest("[data-gif-topic]");
      if (!topic) return;
      query.value = topic.dataset.gifTopic;
      run();
    };
    query.focus();
    run();
  }

  function renderSchedule(pop) {
    const now = Date.now();
    const min = toLocalInput(now + 60_000);
    const queued = scheduled.list();
    const chosen = draft.scheduleAt && draft.scheduleAt > now ? toLocalInput(draft.scheduleAt) : "";
    pop.innerHTML = `<p class="schedule-hint">Scegli quando pubblicare la nota. Resta su questo dispositivo e viene firmata e inviata all’ora scelta, <strong>a patto che OUTKAST sia aperto</strong>: se era chiuso, ti chiede cosa fare.</p><div class="schedule-row"><label>Data e ora<input type="datetime-local" id="schedule-at" min="${min}" value="${chosen}"></label><div class="schedule-quick"><button type="button" data-in="60">Tra 1 ora</button><button type="button" data-in="tomorrow">Domani alle 9</button><button type="button" data-in="week">Tra una settimana</button></div></div><div class="inline-actions"><button type="button" class="primary" id="schedule-set">Programma</button><button type="button" id="schedule-clear" ${draft.scheduleAt ? "" : "hidden"}>Togli programmazione</button></div>${
      queued.length
        ? `<h4 class="schedule-list-title">Note programmate (${queued.length})</h4><ul class="schedule-list">${queued
            .map(
              (item) =>
                `<li data-id="${esc(item.id)}"><span class="schedule-when${item.due <= now ? " is-late" : ""}">${esc(whenLabel(item.due))}${item.due <= now ? " · scaduta" : ""}</span><span class="schedule-text" data-user-content>${esc(item.template.content.slice(0, 90))}</span><span class="schedule-actions"><button type="button" data-now>Pubblica ora</button><button type="button" data-drop>Annulla</button></span></li>`,
            )
            .join("")}</ul>`
        : ""
    }`;
    namespace(pop);
    const field = $("#schedule-at");
    const apply = () => {
      const ms = fromLocalInput(field.value);
      if (!ms || ms < Date.now() + 60_000) return message("Scegli un orario almeno un minuto nel futuro.");
      draft.scheduleAt = ms;
      save();
      refresh();
      closeTool({ focus: true });
    };
    $("#schedule-set").onclick = apply;
    $("#schedule-clear").onclick = () => {
      draft.scheduleAt = null;
      save();
      refresh();
      closeTool({ focus: true });
    };
    pop.querySelector(".schedule-quick").onclick = (event) => {
      const which = event.target.closest("[data-in]")?.dataset.in;
      if (!which) return;
      const d = new Date();
      if (which === "60") d.setTime(d.getTime() + 3_600_000);
      else if (which === "week") d.setDate(d.getDate() + 7);
      else {
        d.setDate(d.getDate() + 1);
        d.setHours(9, 0, 0, 0);
      }
      field.value = toLocalInput(d.getTime());
    };
    pop.onclick = (event) => {
      const row = event.target.closest("li[data-id]");
      if (!row) return;
      if (event.target.closest("[data-now]")) scheduled.publishNow(row.dataset.id);
      else if (event.target.closest("[data-drop]")) scheduled.remove(row.dataset.id);
      else return;
      renderSchedule(pop);
      refresh();
    };
    field.focus();
  }

  // --- poll ----------------------------------------------------------------------------------
  function togglePoll() {
    if (draft.poll) {
      draft.poll = null;
    } else {
      if (draft.reply) return message("Un sondaggio non può essere una risposta: annulla prima la risposta.");
      draft.poll = { ...emptyPoll(), ends: toLocalInput(Date.now() + 24 * 3_600_000) };
    }
    closeTool();
    save();
    refresh();
    if (draft.poll) $("#composer-poll input")?.focus();
  }
  function renderPoll() {
    const box = $("#composer-poll");
    if (!box) return;
    box.hidden = !draft.poll;
    if (!draft.poll) {
      delete box.dataset.shape;
      return box.replaceChildren();
    }
    const { options, type, ends } = draft.poll;
    const signature = JSON.stringify([options.length, type]);
    // Re-render only when the shape changes, so typing in an option never loses focus.
    if (box.dataset.shape === signature) return;
    box.dataset.shape = signature;
    box.innerHTML = `<p class="poll-hint">Il testo della nota è la domanda del sondaggio.</p><ol class="poll-options">${options
      .map(
        (value, i) =>
          `<li><input type="text" data-poll-option="${i}" value="${esc(value)}" placeholder="Opzione ${i + 1}" aria-label="Opzione ${i + 1}" maxlength="200">${options.length > 2 ? `<button type="button" data-poll-remove="${i}" aria-label="Togli l’opzione ${i + 1}">${icon("close", 16)}</button>` : ""}</li>`,
      )
      .join("")}</ol><div class="poll-meta"><button type="button" data-poll-add ${options.length >= MAX_POLL_OPTIONS ? "disabled" : ""}>${icon("plus", 16)} Aggiungi opzione</button><label>Tipo<select data-poll-type><option value="singlechoice" ${type === "singlechoice" ? "selected" : ""}>Scelta singola</option><option value="multiplechoice" ${type === "multiplechoice" ? "selected" : ""}>Scelta multipla</option></select></label><label>Scade il<input type="datetime-local" data-poll-ends min="${toLocalInput(Date.now() + 60_000)}" value="${esc(ends)}"></label></div>`;
    box.oninput = (event) => {
      const option = event.target.closest("[data-poll-option]");
      if (option) draft.poll.options[Number(option.dataset.pollOption)] = option.value;
      else if (event.target.matches("[data-poll-ends]")) draft.poll.ends = event.target.value;
      else return;
      save();
    };
    box.onchange = (event) => {
      if (!event.target.matches("[data-poll-type]")) return;
      draft.poll.type = event.target.value;
      save();
    };
    box.onclick = (event) => {
      const adding = event.target.closest("[data-poll-add]");
      if (adding) {
        if (draft.poll.options.length < MAX_POLL_OPTIONS) draft.poll.options.push("");
      } else {
        const remove = event.target.closest("[data-poll-remove]");
        if (!remove) return;
        draft.poll.options.splice(Number(remove.dataset.pollRemove), 1);
      }
      save();
      delete box.dataset.shape;
      renderPoll();
      if (adding) [...box.querySelectorAll("[data-poll-option]")].at(-1)?.focus();
    };
  }

  // --- the page ------------------------------------------------------------------------------
  function renderAttachments() {
    const box = $("#composer-attachments");
    if (!box) return;
    box.hidden = !draft.attachments.length;
    box.innerHTML = draft.attachments
      .map(
        (a) =>
          `<span class="attachment-chip">${/^image\//.test(a.type) ? `<img src="${esc(a.url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : icon(a.type?.startsWith("video/") ? "play" : "mic", 18)}<span>${fileKind(a.type)}</span><button type="button" data-remove-attachment="${esc(a.url)}" aria-label="Togli ${fileKind(a.type).toLowerCase()} dalla nota" title="Togli">${icon("close", 14)}</button></span>`,
      )
      .join("");
    box.onclick = (event) => {
      const url = event.target.closest("[data-remove-attachment]")?.dataset.removeAttachment;
      if (url) removeAttachment(url);
    };
  }
  function refresh() {
    updateDraftStatus();
    const input = $("#note");
    if (input && input.value !== draft.text) input.value = draft.text;
    const label = $("#reply-label");
    if (label) {
      label.hidden = !draft.reply;
      label.textContent = draft.reply ? "Risposta a " + getProfileName(draft.reply.pubkey) + " — Annulla risposta" : "";
      label.onclick = () => {
        draft.reply = null;
        save();
        refresh();
        onReplyChange(null);
      };
    }
    const sensitive = $("#note-sensitive");
    if (sensitive) sensitive.checked = draft.sensitive === true;
    const button = $("#publish");
    if (button) {
      button.disabled = busy || uploading;
      button.setAttribute("aria-busy", String(busy));
      button.textContent = busy ? "Pubblicazione…" : draft.scheduleAt ? "Programma" : "Pubblica";
    }
    const status = $("#upload-status");
    if (status) status.textContent = uploading ? uploadStatus : "";
    const upload = $("#media-file");
    if (upload) upload.disabled = uploading || busy;
    $('#composer-tools [data-tool="poll"]')?.setAttribute("aria-pressed", String(!!draft.poll));
    const media = $('#composer-tools [data-tool="media"]');
    if (media) media.disabled = uploading || busy;
    const count = $("#schedule-count");
    if (count) {
      const queued = scheduled.list().length;
      count.hidden = !queued;
      count.textContent = String(queued);
    }
    const chip = $("#schedule-chip");
    if (chip) {
      chip.hidden = !draft.scheduleAt;
      chip.replaceChildren();
      if (draft.scheduleAt) {
        const text = document.createElement("span");
        text.textContent = "Programmata per " + whenLabel(draft.scheduleAt);
        const clear = document.createElement("button");
        clear.type = "button";
        clear.textContent = "Togli";
        clear.onclick = () => {
          draft.scheduleAt = null;
          save();
          refresh();
        };
        chip.append(iconNode("clock"), text, clear);
      }
    }
    renderAttachments();
    renderPoll();
  }
  function iconNode(name) {
    const span = document.createElement("span");
    span.className = "chip-icon";
    span.innerHTML = icon(name, 16);
    return span;
  }

  return {
    switchIdentity() {
      epoch++;
      owner = getIdentity();
      loaded.clear();
      $("#composer-poll")?.removeAttribute("data-shape");
      draft = load();
      revision++;
      uploadController?.abort();
      uploading = false;
      closeTool();
      emojiBrowser?.clearStatus();
      refresh();
    },
    replyTarget: () => draft.reply?.id || null,
    reply(note) {
      draft.reply = { id: note.id, pubkey: note.pubkey, tags: note.tags };
      draft.poll = null;
      save();
      refresh();
      onReplyChange(note.id);
      focusInput();
    },
    quote(note) {
      draft.quote = { id: note.id, pubkey: note.pubkey };
      draft.reply = null;
      draft.poll = null;
      save();
      refresh();
      focusInput();
    },
    dispose() {
      epoch++;
      uploadController?.abort();
      gifController?.abort();
      clearTimeout(gifTimer);
      stopOutside();
      closeTool();
    },
    /** What a note written here would be right now: validated, with nothing sent anywhere. */
    snapshot({ replyTo = null } = {}) {
      const value = $("#note")?.value;
      if (typeof value === "string" && value !== draft.text) {
        draft.text = value;
        save();
      }
      const source = replyTo && !draft.reply ? { ...draft, reply: replyTo } : draft;
      return {
        revision,
        owner,
        context,
        fingerprint: JSON.stringify(draft),
        scheduleAt: draft.scheduleAt,
        event: buildNote(source, getIdentity(), { relays: getRelays() }),
      };
    },
    /** Empties the draft a snapshot was taken from, unless it was edited in the meantime. */
    clear(snapshot) {
      if (snapshot.owner !== owner) return;
      const key = keyOf(snapshot.context);
      const target = snapshot.context === context ? draft : loaded.get(key) || readDraft(storage, owner, snapshot.context);
      if (JSON.stringify(target) !== snapshot.fingerprint && snapshot.revision !== revision) return;
      if (snapshot.context === context) {
        draft = emptyDraft();
        save();
        closeTool();
        refresh();
        onReplyChange(null);
      } else persist(emptyDraft(), key);
    },
    setBusy(value) {
      busy = value;
      refresh();
    },
    /** Called when the queue of scheduled notes changes elsewhere. */
    refreshScheduled() {
      refresh();
      if (tool === "schedule") renderSchedule($("#composer-popover"));
    },
    /** Starts from this page's own draft: the home composer, or the reply box of one conversation. */
    bind({ context: next = null } = {}) {
      const input = $("#note");
      if (!input) return;
      stopOutside();
      context = next;
      tool = "";
      draft = load();
      const inThread = !!context;
      input.oninput = () => {
        draft.text = input.value;
        save();
      };
      input.onkeydown = (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && !event.isComposing && !busy && !uploading) {
          event.preventDefault();
          onPublish();
        }
      };
      // Ctrl+V of a picture (a screenshot, a copied image) uploads it straight away. Pasted text stays plain paste.
      input.onpaste = (event) => {
        const files = [...(event.clipboardData?.files || [])].filter((f) => uploadTypeOf(f));
        if (!files.length || event.clipboardData.getData("text/plain")) return;
        event.preventDefault();
        addFiles(files);
      };
      const root = input.closest(".composer");
      if (root) {
        root.ondragover = (event) => {
          if ([...(event.dataTransfer?.types || [])].includes("Files")) event.preventDefault();
        };
        root.ondrop = (event) => {
          const files = [...(event.dataTransfer?.files || [])];
          if (!files.length) return;
          event.preventDefault();
          addFiles(files);
        };
      }
      const tools = document.createElement("div");
      tools.className = "composer-tools";
      tools.id = idPrefix + "composer-tools";
      const toolButton = (name, label, glyph) =>
        `<button type="button" data-tool="${name}" title="${label}" aria-label="${label}" ${name === "poll" ? 'aria-pressed="false"' : 'aria-expanded="false" aria-controls="composer-popover"'}>${glyph}</button>`;
      tools.innerHTML = `<div id="composer-attachments" class="composer-attachments" hidden></div><div id="composer-poll" class="composer-poll" hidden></div><div class="composer-toolbar" role="toolbar" aria-label="Strumenti della nota">${toolButton("media", "Aggiungi foto, video o audio", icon("image", 20))}${toolButton("gif", "Aggiungi una GIF", icon("gif", 20))}${inThread ? "" : toolButton("poll", "Aggiungi un sondaggio", icon("polls", 20))}${toolButton("emoji", "Inserisci un’emoji", icon("emoji", 20))}<button type="button" data-tool="schedule" title="Programma la pubblicazione" aria-label="Programma la pubblicazione" aria-expanded="false" aria-controls="composer-popover">${icon("clock", 20)}<b id="schedule-count" class="tool-count" hidden></b></button>${inThread || !onLongForm ? "" : `<button type="button" data-tool="longform" title="Scrivi un articolo (long form)" aria-label="Scrivi un articolo (long form)">${icon("file", 20)}</button>`}<input type="file" id="media-file" accept="${MEDIA_ACCEPT}" multiple hidden></div><p id="schedule-chip" class="schedule-chip" hidden></p><div id="composer-popover" class="composer-popover" hidden></div><span id="upload-status" role="status" aria-live="polite"></span>`;
      namespace(tools);
      input.after(tools);
      const sensitive = document.createElement("label");
      sensitive.className = "sensitive-setting";
      sensitive.innerHTML = '<input type="checkbox" id="note-sensitive"> Contenuto NSFW o sensibile';
      namespace(sensitive);
      tools.after(sensitive);
      sensitive.querySelector("input").onchange = (e) => {
        draft.sensitive = e.target.checked;
        save();
      };
      const fileInput = $("#media-file");
      fileInput.onchange = (e) => {
        const files = [...(e.target.files || [])];
        e.target.value = "";
        addFiles(files);
      };
      tools.querySelector(".composer-toolbar").onclick = (event) => {
        const button = event.target.closest("[data-tool]");
        if (!button || button.disabled) return;
        const name = button.dataset.tool;
        if (name === "media") {
          closeTool();
          fileInput.click();
        } else if (name === "poll") togglePoll();
        else if (name === "longform") {
          closeTool();
          onLongForm?.(input.value);
        } else openTool(name);
      };
      let collapseTimer = 0;
      root?.addEventListener("focusin", () => {
        clearTimeout(collapseTimer);
        root.classList.add("is-open");
      });
      root?.addEventListener("focusout", () => {
        clearTimeout(collapseTimer);
        collapseTimer = setTimeout(() => {
          if (!root.isConnected || root.contains(document.activeElement)) return;
          const keep = !!(draft.text || draft.reply || draft.attachments.length || draft.poll || draft.scheduleAt || tool);
          root.classList.toggle("is-open", keep);
        }, 140);
      });
      root?.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && tool) {
          event.preventDefault();
          closeTool({ focus: true });
        }
      });
      const outside = (event) => {
        if (tool && !$("#composer-tools")?.contains(event.target)) closeTool();
      };
      document.addEventListener("pointerdown", outside);
      stopOutside = () => {
        clearTimeout(collapseTimer);
        document.removeEventListener("pointerdown", outside);
      };
      $("#publish").onclick = () => onPublish();
      $("#publish").title = "Pubblica (Ctrl/⌘ + Invio)";
      refresh();
    },
  };
  function focusInput() {
    const input = $("#note");
    const guestComposer = input?.closest(".guest-composer");
    if (guestComposer) guestComposer.open = true;
    input?.focus();
    input?.scrollIntoView?.({ block: "nearest" });
  }
}
