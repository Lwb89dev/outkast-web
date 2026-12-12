import { secureRelay } from "./relay-directory.js";
import { inspectInvoice, sha256Hex } from "./invoices.js";
import { finalizeEvent, getPublicKey } from "nostr-tools/pure";
import * as nip04 from "nostr-tools/nip04";
import * as nip44 from "nostr-tools/nip44";

export function parseNwc(uri) {
  const u = new URL(uri);
  const secret = u.searchParams.get("secret");
  const relays = u.searchParams.getAll("relay");
  if (
    u.protocol !== "nostr+walletconnect:" ||
    !/^[a-f0-9]{64}$/.test(u.hostname) ||
    !/^[a-f0-9]{64}$/.test(secret || "") ||
    !relays.length ||
    relays.length > 4 ||
    u.username ||
    u.password ||
    u.hash ||
    relays.some((r) => !secureRelay(r))
  )
    throw new Error("Connessione NWC non valida.");
  const key = Uint8Array.from(secret.match(/../g), (b) => parseInt(b, 16));
  return {
    wallet: u.hostname,
    key,
    relays: [...new Set(relays)],
    client: getPublicKey(key),
  };
}

export function createNwc(pool) {
  let connection = null,
    active = null,
    preparing = false;
  return {
    get connected() {
      return !!connection;
    },
    connect(uri) {
      this.disconnect();
      connection = parseNwc(uri);
    },
    disconnect() {
      active?.();
      active = null;
      if (connection) pool.close?.(connection.relays);
      connection?.key.fill(0);
      connection = null;
    },
    async pay(invoice) {
      if (!connection) throw new Error("Collega prima NWC.");
      if (active || preparing) throw new Error("Una richiesta è già in corso.");
      preparing = true;
      try {
        const invoiceDetails = inspectInvoice(invoice);
        invoice = invoiceDetails.invoice;
        const c = connection;
        const info = await pool.querySync(c.relays, {
          kinds: [13194],
          authors: [c.wallet],
          limit: 1,
        });
        if (connection !== c) throw new Error("Connessione cambiata.");
        const latest = info.sort((a, b) => b.created_at - a.created_at)[0];
        if (!latest?.content.split(/\s+/).includes("pay_invoice"))
          throw new Error("Il wallet non dichiara il supporto pay_invoice.");
        const modes = latest.tags
          .find((t) => t[0] === "encryption")?.[1]
          ?.split(" ") || ["nip04"];
        const mode = modes.includes("nip44_v2")
          ? "nip44_v2"
          : modes.includes("nip04")
            ? "nip04"
            : null;
        if (!mode) throw new Error("Cifratura NWC non supportata.");
        const conversation =
          mode === "nip44_v2"
            ? nip44.getConversationKey(c.key, c.wallet)
            : null;
        const plaintext = JSON.stringify({
          method: "pay_invoice",
          params: { invoice },
        });
        const content = conversation
          ? nip44.encrypt(plaintext, conversation)
          : await nip04.encrypt(c.key, c.wallet, plaintext);
        const request = finalizeEvent(
          {
            kind: 23194,
            created_at: Math.floor(Date.now() / 1000),
            tags: [
              ["p", c.wallet],
              ["encryption", mode],
            ],
            content,
          },
          c.key,
        );
        if (connection !== c) throw new Error("Connessione cambiata.");
        return await new Promise((resolve, reject) => {
          let settled = false,
            subscription;
          const finish = (error, result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            subscription?.close();
            active = null;
            error ? reject(error) : resolve(result);
          };
          const timer = setTimeout(
            () =>
              finish(
                new Error(
                  "Risposta non ricevuta: verifica il pagamento nel wallet prima di riprovare.",
                ),
              ),
            45000,
          );
          active = () =>
            finish(
              new Error(
                "Connessione chiusa: verifica eventuali pagamenti nel wallet.",
              ),
            );
          subscription = pool.subscribeMany(
            c.relays,
            {
              kinds: [23195],
              authors: [c.wallet],
              "#e": [request.id],
              "#p": [c.client],
            },
            {
              async onevent(e) {
                try {
                  const response = JSON.parse(
                    conversation
                      ? nip44.decrypt(e.content, conversation)
                      : await nip04.decrypt(c.key, c.wallet, e.content),
                  );
                  if (response.result_type !== "pay_invoice") return;
                  if (response.error)
                    finish(
                      new Error(
                        response.error.message || "Pagamento rifiutato.",
                      ),
                    );
                  else if (
                    /^[a-f0-9]{64}$/i.test(response.result?.preimage || "")
                  ) {
                    const hash = await sha256Hex(
                      Uint8Array.from(
                        response.result.preimage.match(/../g),
                        (b) => parseInt(b, 16),
                      ),
                    );
                    if (hash === invoiceDetails.paymentHash)
                      finish(null, response.result);
                  }
                } catch {
                  /* Ignore malformed responses. */
                }
              },
            },
          );
          Promise.any(pool.publish(c.relays, request)).catch(() =>
            finish(
              new Error(
                "Invio non confermato: verifica il wallet prima di riprovare.",
              ),
            ),
          );
        });
      } finally {
        preparing = false;
      }
    },
  };
}
