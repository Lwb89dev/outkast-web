import {
  unlockList,
  listIds,
  listTemplate,
} from "../services/private-lists.js";
export function showListDialog({
  kind,
  type,
  pool,
  getRelays,
  getIdentity,
  getSigner,
  sendTemplate,
  onSaved,
}) {
  const dialog = document.createElement("dialog");
  dialog.className = "zap-dialog";
  dialog.innerHTML =
    '<h3>Gestisci lista Nostr</h3><p>Modifica gli elementi pubblici e quelli cifrati. Gli altri tipi di elementi vengono conservati.</p><button id="list-load">Carica lista e sblocca privati</button><form id="list-editor" class="settings-form" hidden><label>Elementi pubblici (uno per riga)<textarea name="public" rows="6"></textarea></label><label>Elementi privati cifrati (uno per riga)<textarea name="private" rows="6"></textarea></label><button>Salva lista Nostr</button></form><p id="list-status" role="status"></p><button id="list-close">Chiudi</button>';
  document.body.append(dialog);
  dialog.showModal();
  const identity = getIdentity();
  let existing,
    privateTags = [],
    ready = false;
  const status = dialog.querySelector("#list-status"),
    form = dialog.querySelector("form");
  const current = () => {
    if (!identity || identity !== getIdentity() || !dialog.isConnected)
      throw new Error("Sessione cambiata: riapri la lista.");
  };
  const latest = async () => {
    const events = await pool.querySync(getRelays(), {
      kinds: [kind],
      authors: [identity],
      limit: 1,
    });
    current();
    return events.sort((a, b) => b.created_at - a.created_at)[0];
  };
  dialog.querySelector("#list-close").onclick = () => dialog.close();
  dialog.onclose = () => {
    privateTags = [];
    existing = null;
    form.reset();
    dialog.remove();
  };
  dialog.querySelector("#list-load").onclick = async (e) => {
    e.target.disabled = true;
    ready = false;
    form.hidden = true;
    try {
      current();
      existing = await latest();
      privateTags = await unlockList(existing, identity, getSigner());
      current();
      form.elements.public.value = (existing?.tags || [])
        .filter((t) => t[0] === type)
        .map((t) => t[1])
        .join("\n");
      form.elements.private.value = privateTags
        .filter((t) => t[0] === type)
        .map((t) => t[1])
        .join("\n");
      ready = true;
      onSaved(
        (existing?.tags || []).filter((t) => t[0] === type).map((t) => t[1]),
        privateTags.filter((t) => t[0] === type).map((t) => t[1]),
        { publicTags: existing?.tags || [], privateTags },
      );
      form.hidden = false;
      status.textContent =
        "Lista caricata. Il salvataggio sostituisce solo gli elementi di questo tipo.";
    } catch (err) {
      status.textContent = err.message;
    } finally {
      e.target.disabled = false;
    }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!ready) return;
    const button = e.submitter;
    button.disabled = true;
    try {
      current();
      const publicIds = listIds(form.elements.public.value, type),
        privateIds = listIds(form.elements.private.value, type);
      const fresh = await latest();
      if (fresh?.id !== existing?.id)
        throw new Error(
          "La lista è cambiata su un altro client: ricaricala prima di salvare.",
        );
      const template = await listTemplate({
        kind,
        type,
        publicIds,
        privateIds,
        existing,
        privateTags,
        identity,
        signer: getSigner(),
      });
      current();
      existing = await sendTemplate(template);
      privateTags = await unlockList(existing, identity, getSigner());
      current();
      onSaved(publicIds, privateIds, {
        publicTags: existing.tags,
        privateTags,
      });
      status.textContent = "Lista salvata.";
    } catch (err) {
      status.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  };
}
