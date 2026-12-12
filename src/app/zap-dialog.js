import { escapeHtml } from "../lib/content.js";
import { requestZap } from "../services/zaps.js";
import { zapDefaults } from "../services/settings-schema.js";
import { profileName } from "../services/profiles.js";
// The QR encoder is a chunk of its own: it is only needed once an invoice has been prepared.
async function drawQr(host, invoice, stillCurrent) {
  try {
    const { qrSvg, lightningQrText } = await import("../lib/qr.js");
    if (!stillCurrent()) return;
    host.innerHTML = qrSvg(lightningQrText(invoice), { label: "Codice QR della fattura Lightning" });
    const caption = document.createElement("small");
    caption.textContent = "Inquadra il codice con un wallet Lightning.";
    const open = document.createElement("a");
    open.href = "lightning:" + invoice; // phones hand it to the installed wallet
    open.textContent = "Apri nel wallet";
    host.append(caption, open);
  } catch {
    if (stillCurrent()) host.textContent = "Fattura troppo lunga per un codice QR: copiala nel wallet.";
  }
}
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
  dialog.innerHTML = `<form id="zap-form" class="settings-form"><h3>Invia uno zap</h3><p id="zap-recipient" class="zap-recipient" data-user-content>${escapeHtml(profileName(recipient, null))}</p>${presets}<label>Satoshi<input name="sats" type="number" min="1" step="1" value="${defaults.amount}" required></label><label>Commento<input name="comment" maxlength="280"></label><button>Prepara fattura</button></form><section id="zap-preview" hidden></section><p id="zap-status" class="zap-status status-line" role="status"></p><button id="zap-close">Chiudi</button>`;
  document.body.append(dialog);
  dialog.showModal();
  const abort = new AbortController();
  let prepared = null,
    revision = 0;
  const status = dialog.querySelector("#zap-status"),
    preview = dialog.querySelector("#zap-preview");
  // Failures look like failures: a red alert (announced at once), never the same grey line as progress.
  // `connect` adds a red button that leads to the Lightning page when no wallet is linked yet.
  const say = (text, tone = "info", { connect = false } = {}) => {
    status.className = "zap-status status-line" + (tone === "error" ? " is-error" : "");
    status.setAttribute("role", tone === "error" ? "alert" : "status");
    status.textContent = text;
    if (connect) {
      const go = document.createElement("button");
      go.type = "button";
      go.className = "danger-solid";
      go.dataset.go = "nwc";
      go.textContent = "Collega un wallet NWC";
      go.onclick = () => dialog.close(); // the page-level [data-go] handler then opens Lightning
      status.append(go);
    }
  };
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
      say("Connetti la tua identità.", "error");
      return;
    }
    const button = e.submitter;
    button.disabled = true;
    cancel();
    const token = revision;
    say("Richiesta fattura…");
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
      preview.innerHTML = `<p>Importo: <strong>${escapeHtml(prepared.sats)} sat</strong></p><div class="zap-qr" id="zap-qr" aria-live="polite"></div><label>Fattura<textarea readonly></textarea></label><div class="message-controls"><button id="zap-copy">Copia fattura</button><button id="zap-pay">Paga con NWC</button></div>`;
      preview.querySelector("textarea").value = prepared.invoice;
      drawQr(preview.querySelector("#zap-qr"), prepared.invoice, () => revision === token && dialog.isConnected);
      preview.querySelector("#zap-copy").onclick = async () => {
        try {
          await navigator.clipboard.writeText(prepared.invoice);
          say("Fattura copiata.");
        } catch {
          say("Seleziona e copia la fattura dal campo.", "error");
        }
      };
      preview.querySelector("#zap-pay").onclick = async () => {
        const invoice = prepared;
        if (!invoice || identity !== getIdentity()) {
          say("Sessione cambiata: prepara una nuova fattura.", "error");
          return;
        }
        const pay = preview.querySelector("#zap-pay");
        if (!nwc.connected) return say("Collega prima NWC.", "error", { connect: true });
        pay.disabled = true;
        button.disabled = true;
        say("Pagamento in corso…");
        try {
          await nwc.pay(invoice.invoice);
          onPaid();
          say("Pagamento confermato dal wallet. La ricevuta arriverà sui relay.");
          prepared = null;
        } catch (err) {
          say(err.message, "error", { connect: !nwc.connected });
          pay.disabled = false;
        } finally {
          button.disabled = false;
        }
      };
      say("Fattura verificata per importo e richiesta. Scansiona il codice QR con il tuo wallet Lightning, oppure conferma il pagamento con NWC.");
    } catch (err) {
      say(err.message, "error");
    } finally {
      button.disabled = false;
    }
  };
}
