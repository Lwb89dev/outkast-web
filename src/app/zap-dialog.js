import { escapeHtml } from "../lib/content.js";
import { requestZap } from "../services/zaps.js";
import { zapDefaults } from "../services/settings-schema.js";
import { profileName } from "../services/profiles.js";
export function openZapDialog({
  recipient,
  note,
  getProfile,
  getIdentity,
  getSigner,
  getRelays,
  nwc,
  onPaid = () => {},
}) {
  // Amount and quick amounts come from Settings → Preferences; the recipient is shown by name, never by key.
  const defaults = zapDefaults();
  const presets = defaults.presets.length
    ? `<div class="choice-row zap-presets" role="group" aria-label="Importi rapidi">${defaults.presets.map((sats) => `<button type="button" data-zap-preset="${Number(sats)}">${Number(sats)}</button>`).join("")}</div>`
    : "";
  const dialog = document.createElement("dialog");
  dialog.className = "zap-dialog";
  dialog.innerHTML = `<form id="zap-form" class="settings-form"><h3>Invia uno zap</h3><p id="zap-recipient" class="zap-recipient" data-user-content>${escapeHtml(profileName(recipient, null))}</p>${presets}<label>Satoshi<input name="sats" type="number" min="1" step="1" value="${defaults.amount}" required></label><label>Commento<input name="comment" maxlength="280"></label><button>Prepara fattura</button></form><section id="zap-preview" hidden></section><p id="zap-status" role="status"></p><button id="zap-close">Chiudi</button>`;
  document.body.append(dialog);
  dialog.showModal();
  const abort = new AbortController();
  let prepared = null,
    revision = 0;
  const status = dialog.querySelector("#zap-status"),
    preview = dialog.querySelector("#zap-preview");
  const cancel = () => {
    revision++;
    prepared = null;
    preview.hidden = true;
  };
  dialog.querySelector("#zap-form").oninput = cancel;
  dialog.querySelectorAll("[data-zap-preset]").forEach((button) => {
    button.onclick = () => {
      dialog.querySelector('input[name="sats"]').value = button.dataset.zapPreset;
      cancel();
    };
  });
  Promise.resolve(getProfile(recipient))
    .then((profile) => {
      const label = dialog.querySelector("#zap-recipient");
      if (label?.isConnected) label.textContent = profileName(recipient, profile);
    })
    .catch(() => {});
  dialog.querySelector("#zap-close").onclick = () => dialog.close();
  dialog.onclose = () => {
    abort.abort();
    dialog.remove();
  };
  dialog.querySelector("#zap-form").onsubmit = async (e) => {
    e.preventDefault();
    const identity = getIdentity();
    if (!identity) {
      status.textContent = "Connetti la tua identità.";
      return;
    }
    const button = e.submitter;
    button.disabled = true;
    cancel();
    const token = revision;
    status.textContent = "Richiesta fattura…";
    try {
      const fields = new FormData(e.target);
      prepared = await requestZap({
        profile: await getProfile(recipient),
        recipient,
        note,
        sats: Number(fields.get("sats")),
        comment: fields.get("comment"),
        relays: getRelays(),
        identity,
        signEvent: (event) => getSigner().signEvent(event),
        isCurrent: () =>
          identity === getIdentity() &&
          dialog.isConnected &&
          revision === token,
        signal: abort.signal,
      });
      preview.hidden = false;
      preview.innerHTML = `<p>Importo: <strong>${escapeHtml(prepared.sats)} sat</strong></p><label>Fattura<textarea readonly></textarea></label><div class="message-controls"><button id="zap-copy">Copia fattura</button><button id="zap-pay">Paga con NWC</button></div>`;
      preview.querySelector("textarea").value = prepared.invoice;
      preview.querySelector("#zap-copy").onclick = async () => {
        try {
          await navigator.clipboard.writeText(prepared.invoice);
          status.textContent = "Fattura copiata.";
        } catch {
          status.textContent = "Seleziona e copia la fattura dal campo.";
        }
      };
      preview.querySelector("#zap-pay").onclick = async () => {
        const invoice = prepared;
        if (!invoice || identity !== getIdentity()) {
          status.textContent = "Sessione cambiata: prepara una nuova fattura.";
          return;
        }
        const pay = preview.querySelector("#zap-pay");
        pay.disabled = true;
        button.disabled = true;
        status.textContent = "Pagamento in corso…";
        try {
          await nwc.pay(invoice.invoice);
          onPaid();
          status.textContent =
            "Pagamento confermato dal wallet. La ricevuta arriverà sui relay.";
          prepared = null;
        } catch (err) {
          status.textContent = err.message;
        } finally {
          button.disabled = false;
        }
      };
      status.textContent =
        "Fattura verificata per importo e richiesta. Conferma il pagamento con NWC o copiala nel wallet.";
    } catch (err) {
      status.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  };
}
