import { createComposer } from "./composer.js";
import { renderText } from "../lib/content.js";
import { avatar } from "../ui/profile-card.js";
import { profileName } from "../services/profiles.js";
import { icon } from "../ui/icons.js";

export function openQuoteComposer({ note, trigger, getIdentity, getProfile, getSigner,
  getRelays, getEmojiLibrary, scheduled, message, onPublish, onCancelPublish, onClose,
}) {
  const owner = getIdentity();
  const dialog = document.createElement("dialog");
  dialog.className = "quote-dialog";
  dialog.setAttribute("aria-labelledby", "quote-dialog-title");
  dialog.innerHTML = `<header class="quote-dialog-head"><button type="button" class="icon-button" data-quote-close aria-label="Chiudi citazione">${icon("close", 22)}</button><h2 id="quote-dialog-title">Cita nota</h2><span id="quote-draft-status" role="status"></span></header><div class="composer is-open"><div class="quote-author">${avatar(owner || "guest", getProfile(owner), { interactive: false })}</div><div class="compose-body"><button type="button" id="quote-reply-label" hidden></button><textarea id="quote-note" placeholder="Aggiungi un commento…" aria-label="Commento alla nota citata" rows="3"></textarea><div class="quote-preview"></div><div class="compose-actions"><button type="button" class="primary" id="quote-publish">Pubblica</button></div></div></div><p class="quote-publish-error" role="alert" hidden></p><button type="button" class="text-button quote-cancel-publish" data-quote-cancel-publish hidden>Annulla pubblicazione</button>`;
  document.body.append(dialog);
  let pending = false, disposed = false;
  const status = dialog.querySelector(".quote-publish-error");
  const say = (text) => { status.hidden = false; status.textContent = text; message(text); };
  const closeButton = dialog.querySelector("[data-quote-close]");
  const cancelPublish = dialog.querySelector("[data-quote-cancel-publish]");
  const composer = createComposer({
    container: dialog, idPrefix: "quote-", getIdentity, getSigner, getRelays, getEmojiLibrary, scheduled, message: say,
    getProfileName: (key) => profileName(key, getProfile(key)),
    onPublish: async () => {
      if (pending || owner !== getIdentity()) return;
      pending = true;
      closeButton.disabled = true;
      cancelPublish.hidden = false;
      status.hidden = true;
      try {
        if (await onPublish(composer, { onError: say, onSending: () => { cancelPublish.hidden = true; } })) close();
      }
      finally { pending = false; closeButton.disabled = false; cancelPublish.hidden = true; }
    },
  });
  composer.bind({ context: "quote:" + note.id });
  composer.quote(note);
  const preview = dialog.querySelector(".quote-preview");
  preview.innerHTML = renderText("", { event: { tags: [["q", note.id]], content: "" } });
  dialog.querySelector("#quote-note").after(preview);
  dialog.querySelector(".composer-toolbar").append(dialog.querySelector("#quote-publish"));
  dialog.querySelector(".compose-actions").remove();
  closeButton.onclick = () => { if (!pending) close(); };
  cancelPublish.onclick = onCancelPublish;
  dialog.addEventListener("cancel", (event) => { if (pending) event.preventDefault(); });
  dialog.addEventListener("click", (event) => {
    if (pending || event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
  });
  function finish() {
    if (disposed) return;
    disposed = true;
    composer.dispose();
    dialog.remove();
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    onClose?.();
  }
  function close() { dialog.close(); finish(); }
  dialog.addEventListener("close", finish, { once: true });
  dialog.showModal();
  dialog.querySelector("#quote-note").focus();
  return { close };
}
