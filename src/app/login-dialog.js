import { safeWebUrl } from "../lib/safe-url.js";
export function showRemoteLogin({ session, getRelays, onConnected }) {
  const dialog = document.createElement("dialog");
  dialog.className = "zap-dialog";
  dialog.innerHTML =
    '<h3>Signer remoto NIP-46</h3><p>La chiave dell’identità resta nel signer. Questo browser conserva solo una chiave di comunicazione per riconnettersi da solo; «Disconnetti» la elimina.</p><form class="settings-form" id="bunker-form"><label>URI bunker<input name="bunker" type="password" placeholder="bunker://…" required autocomplete="off"></label><button>Connetti bunker</button></form><button id="pair-generate">Genera URI nostrconnect</button><textarea id="pair-uri" readonly hidden aria-label="URI per il signer"></textarea><p id="remote-status" role="status"></p><a id="remote-auth" hidden target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Apri autorizzazione del signer</a><button id="remote-cancel">Annulla</button>';
  document.body.append(dialog);
  dialog.showModal();
  let connected = false,
    pending = false;
  const status = dialog.querySelector("#remote-status");
  const button = dialog.querySelector("#pair-generate");
  const submit = dialog.querySelector("form button");
  const busy = (value) => {
    pending = value;
    button.disabled = value;
    submit.disabled = value;
  };
  const accept = async (result) => {
    if (!dialog.isConnected) {
      session.close();
      return;
    }
    await onConnected(result);
    connected = true;
    dialog.close();
  };
  dialog.querySelector("#remote-cancel").onclick = () => dialog.close();
  dialog.onclose = () => {
    if (!connected) session.close();
    dialog.remove();
  };
  dialog.querySelector("#bunker-form").onsubmit = async (e) => {
    e.preventDefault();
    if (pending) return;
    busy(true);
    status.textContent = "In attesa del signer…";
    try {
      await accept(await session.connect(new FormData(e.target).get("bunker")));
    } catch (err) {
      status.textContent = err.message;
    } finally {
      busy(false);
    }
  };
  button.onclick = async () => {
    if (pending) return;
    busy(true);
    try {
      const { uri, result } = session.pairing(getRelays().filter((u) => u.startsWith("wss:")).slice(0, 4));
      const input = dialog.querySelector("#pair-uri");
      input.hidden = false;
      input.value = uri;
      status.textContent =
        "Copia questo URI nel tuo signer per autorizzare la connessione.";
      await accept(await result);
    } catch (err) {
      status.textContent = err.message;
    } finally {
      busy(false);
    }
  };
  return (url) => {
    const link = dialog.querySelector("#remote-auth");
    const safe = safeWebUrl(url, { httpsOnly: true });
    if (!safe) {
      status.textContent =
        "Il signer ha proposto un URL di autorizzazione non consentito.";
      return;
    }
    link.href = safe;
    link.hidden = false;
    status.textContent =
      "Il signer richiede un’autorizzazione esterna. Verifica il dominio prima di aprire il link.";
  };
}

// "Add account": how the new account will sign. The current account stays signed in either way.
export function showAccountChoice({ extension, onExtension, onRemote }) {
  const dialog = document.createElement("dialog");
  dialog.className = "zap-dialog account-choice";
  dialog.innerHTML =
    '<h3>Aggiungi un account</h3><p>L’account attuale resta collegato: potrai tornare su di esso dal menu del profilo.</p><div class="account-choice-options"><button type="button" id="choose-extension">Estensione del browser (NIP-07)</button><button type="button" id="choose-remote">Signer remoto (NIP-46)</button></div><p class="search-help" id="choice-hint">L’estensione usa l’account che hai scelto al suo interno in questo momento.</p><button type="button" id="choice-cancel">Annulla</button>';
  document.body.append(dialog);
  const pick = (action) => () => {
    dialog.close();
    action();
  };
  const withExtension = dialog.querySelector("#choose-extension");
  withExtension.onclick = pick(onExtension);
  if (!extension) {
    withExtension.disabled = true;
    dialog.querySelector("#choice-hint").textContent = "Nessuna estensione Nostr trovata in questo browser.";
  }
  dialog.querySelector("#choose-remote").onclick = pick(onRemote);
  dialog.querySelector("#choice-cancel").onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
}
