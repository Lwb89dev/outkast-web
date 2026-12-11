import { nip19 } from "nostr-tools";
import { emptyDraft, readDraft, buildNote } from "../services/drafts.js";
import { uploadMedia, blossomServer } from "../services/blossom.js";
import { preferredMediaServer } from "../services/settings-schema.js";

export function createComposer({
  getIdentity,
  getSigner,
  message,
  onPublish,
  getProfileName = () => "Utente Nostr",
  storage = localStorage,
}) {
  let owner = getIdentity(),
    draft = readDraft(storage, owner),
    revision = 0,
    epoch = 0,
    busy = false,
    uploading = false,
    uploadController,
    persisted = true;
  function save() {
    revision++;
    try {
      storage.setItem(
        "outkast-draft:" + (owner || "guest"),
        JSON.stringify(draft),
      );
      persisted = true;
    } catch {
      persisted = false;
      message("Spazio locale non disponibile: la bozza resta solo in memoria.");
    }
    updateDraftStatus();
  }
  function updateDraftStatus() {
    const status = document.querySelector("#draft-status");
    if (status)
      status.textContent =
        draft.text || draft.reply
          ? persisted
            ? "Bozza salvata"
            : "Bozza in memoria"
          : "Bozza locale";
  }
  function refresh() {
    updateDraftStatus();
    const input = document.querySelector("#note");
    if (input) input.value = draft.text;
    const label = document.querySelector("#reply-label");
    if (label) {
      label.hidden = !draft.reply;
      label.textContent = draft.reply
        ? "Risposta a " +
          getProfileName(draft.reply.pubkey) + " — Annulla risposta"
        : "";
      label.onclick = () => {
        draft.reply = null;
        save();
        refresh();
      };
    }
    const sensitive = document.querySelector("#note-sensitive");
    if (sensitive) sensitive.checked = draft.sensitive === true;
    const button = document.querySelector("#publish");
    if (button) {
      button.disabled = busy || uploading;
      button.setAttribute("aria-busy", String(busy));
      button.textContent = busy ? "Pubblicazione…" : "Pubblica";
    }
    const status = document.querySelector("#upload-status");
    if (status) status.textContent = uploading ? "Caricamento in corso…" : "";
    const upload = document.querySelector("#media-file");
    if (upload) upload.disabled = uploading || busy;
  }
  function focusInput() {
    const input = document.querySelector("#note");
    const guestComposer = input?.closest(".guest-composer");
    if (guestComposer) guestComposer.open = true;
    input?.focus();
  }
  return {
    switchIdentity() {
      epoch++;
      owner = getIdentity();
      draft = readDraft(storage, owner);
      revision++;
      uploadController?.abort();
      uploading = false;
      refresh();
    },
    reply(note) {
      draft.reply = { id: note.id, pubkey: note.pubkey, tags: note.tags };
      save();
      refresh();
      focusInput();
    },
    quote(note) {
      draft.text +=
        (draft.text ? "\n\n" : "") +
        "nostr:" +
        nip19.neventEncode({ id: note.id, author: note.pubkey });
      save();
      refresh();
      focusInput();
    },
    snapshot({ replyTo = null } = {}) {
      const value = document.querySelector("#note")?.value;
      if (typeof value === "string" && value !== draft.text) {
        draft.text = value;
        save();
      }
      return {
        revision,
        owner,
        event: buildNote(
          replyTo && !draft.reply ? { ...draft, reply: replyTo } : draft,
          getIdentity(),
        ),
      };
    },
    clear(snapshot) {
      if (snapshot.owner !== owner || snapshot.revision !== revision) return;
      draft = emptyDraft();
      save();
      refresh();
    },
    setBusy(value) {
      busy = value;
      refresh();
    },
    bind() {
      const input = document.querySelector("#note");
      if (!input) return;
      input.oninput = () => {
        draft.text = input.value;
        save();
      };
      input.onkeydown = (event) => {
        if (
          (event.ctrlKey || event.metaKey) &&
          event.key === "Enter" &&
          !event.isComposing &&
          !busy &&
          !uploading
        ) {
          event.preventDefault();
          onPublish();
        }
      };
      const actions = document.createElement("details");
      actions.className = "composer-tools";
      actions.innerHTML =
        '<summary>Allega foto, video o audio</summary><div class="attachment-fields"><label>Server Blossom HTTPS<input id="blossom-server" type="url" placeholder="https://tuo-server-blossom.example/"></label><label>Allega file (max 25 MB)<input id="media-file" type="file" accept="image/jpeg,image/png,image/gif,image/webp,image/avif,video/mp4,video/webm,audio/mpeg,audio/ogg,audio/webm,audio/wav"></label><small>Il file viene caricato pubblicamente sul server scelto, con i suoi metadati originali.</small><span id="upload-status" role="status"></span></div>';
      input.after(actions);
      const sensitive = document.createElement("label");
      sensitive.className = "sensitive-setting";
      sensitive.innerHTML = '<input type="checkbox" id="note-sensitive"> Contenuto NSFW o sensibile';
      actions.after(sensitive);
      sensitive.querySelector("input").checked = draft.sensitive === true;
      sensitive.querySelector("input").onchange = (e) => { draft.sensitive = e.target.checked; save(); };
      const server = document.querySelector("#blossom-server");
      try {
        server.value = storage.getItem("outkast-blossom-server") || preferredMediaServer(storage) || "";
      } catch {}
      server.onchange = () => {
        try {
          storage.setItem(
            "outkast-blossom-server",
            blossomServer(server.value).href,
          );
        } catch {
          message("Inserisci un server Blossom HTTPS valido.");
        }
      };
      document.querySelector("#media-file").onchange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!getIdentity())
          return message("Connetti la tua identità prima di caricare file.");
        if (uploading || busy) return;
        const identity = getIdentity();
        const capturedOwner = owner,
          capturedEpoch = epoch;
        uploading = true;
        uploadController = new AbortController();
        refresh();
        try {
          const media = await uploadMedia({
            file,
            server: server.value,
            identity,
            signEvent: (event) => getSigner().signEvent(event),
            isCurrent: () =>
              capturedEpoch === epoch &&
              capturedOwner === owner &&
              identity === getIdentity(),
            signal: uploadController.signal,
          });
          draft.attachments.push(media);
          draft.text += (draft.text ? "\n" : "") + media.url;
          save();
          message("File caricato e aggiunto alla bozza.");
        } catch (err) {
          message(
            err.name === "AbortError" ? "Upload annullato." : err.message,
          );
        } finally {
          if (capturedEpoch === epoch && capturedOwner === owner) {
            uploading = false;
            refresh();
          }
        }
      };
      document.querySelector("#publish").onclick = onPublish;
      document.querySelector("#publish").title = "Pubblica (Ctrl/⌘ + Invio)";
      refresh();
    },
  };
}
