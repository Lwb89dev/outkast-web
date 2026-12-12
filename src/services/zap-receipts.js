import { remoteJson } from "../lib/remote-json.js";
import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
import { bech32 } from "@scure/base";
import { lightningEndpoint } from "./zaps.js";
import { inspectInvoice, sha256Hex } from "./invoices.js";
const tags = (e, k) => e.tags.filter((t) => t[0] === k).map((t) => t[1]);
export function createZapValidator({
  getProfile,
  getTarget,
  fetchImpl = fetch,
  onChange = () => {},
  isDeleted = () => false,
}) {
  const valid = new Map(),
    errors = new Map(),
    pending = new Map(),
    providers = new Map();
  let active = 0;
  const waiting = [];
  async function acquire() {
    if (active >= 4) await new Promise((resolve) => waiting.push(resolve));
    else active++;
  }
  function release() {
    if (waiting.length) waiting.shift()();
    else active--;
  }
  return {
    valid,
    errors,
    async validate(receipt) {
      if (valid.has(receipt.id)) return valid.get(receipt.id);
      if (pending.has(receipt.id)) return pending.get(receipt.id);
      if (errors.has(receipt.id) || pending.size >= 64) return null;
      const job = (async () => {
        await acquire();
        try {
          if (receipt.kind !== 9735 || !verifyEvent(receipt))
            throw new Error("Firma della ricevuta non valida.");
          const descriptions = tags(receipt, "description"),
            invoices = tags(receipt, "bolt11");
          if (descriptions.length !== 1 || invoices.length !== 1)
            throw new Error("Ricevuta zap incompleta.");
          const request = JSON.parse(descriptions[0]);
          if (request.kind !== 9734 || !verifyEvent(request))
            throw new Error("Richiesta zap non valida.");
          const recipients = tags(request, "p");
          if (
            recipients.length !== 1 ||
            tags(receipt, "p").length !== 1 ||
            tags(receipt, "p")[0] !== recipients[0]
          )
            throw new Error("Destinatario della ricevuta non corrispondente.");
          const recipient = recipients[0];
          for (const k of ["e", "a"]) {
            const a = tags(request, k),
              b = tags(receipt, k);
            if (
              a.length > 1 ||
              b.length !== a.length ||
              a.some((v, i) => v !== b[i])
            )
              throw new Error("Oggetto dello zap non corrispondente.");
          }
          if (
            tags(receipt, "P").length &&
            (tags(receipt, "P").length !== 1 ||
              tags(receipt, "P")[0] !== request.pubkey)
          )
            throw new Error("Mittente non corrispondente.");
          const targetId = tags(request, "e")[0],
            address = tags(request, "a")[0];
          if (targetId || address) {
            const target = await getTarget(targetId, address);
            if (
              !target ||
              (target.pubkey !== recipient &&
                !target.tags.some((t) => t[0] === "zap" && t[1] === recipient))
            )
              throw new Error(
                "Destinatario non autorizzato per questo contenuto.",
              );
          }
          const profile = await getProfile(recipient),
            endpoint = lightningEndpoint(profile);
          let provider = providers.get(endpoint.href);
          if (!provider || provider.expires < Date.now()) {
            const data = await remoteJson(endpoint, { fetchImpl });
            if (
              data.allowsNostr !== true ||
              !/^[a-f0-9]{64}$/.test(data.nostrPubkey || "")
            )
              throw new Error("Provider non compatibile.");
            provider = { key: data.nostrPubkey, expires: Date.now() + 300000 };
            providers.set(endpoint.href, provider);
            if (providers.size > 256)
              providers.delete(providers.keys().next().value);
          }
          if (receipt.pubkey !== provider.key)
            throw new Error(
              "La ricevuta non è firmata dal provider del destinatario.",
            );
          const expectedLnurl = bech32.encode(
            "lnurl",
            bech32.toWords(new TextEncoder().encode(endpoint.href)),
            2000,
          );
          const lnurls = tags(request, "lnurl");
          if (
            lnurls.length > 1 ||
            (lnurls.length === 1 &&
              lnurls[0].toLowerCase() !== expectedLnurl.toLowerCase())
          )
            throw new Error("LNURL non corrispondente.");
          const amounts = tags(request, "amount");
          if (
            amounts.length > 1 ||
            (amounts.length === 1 && !/^\d+$/.test(amounts[0]))
          )
            throw new Error("Importo non valido.");
          const hash = await sha256Hex(
            new TextEncoder().encode(descriptions[0]),
          );
          const invoice = inspectInvoice(invoices[0], {
            allowExpired: true,
            descriptionHash: hash,
            ...(amounts.length ? { amount: amounts[0] } : {}),
          });
          const preimages = tags(receipt, "preimage");
          if (preimages.length > 1) throw new Error("Preimage ambiguo.");
          if (preimages.length) {
            if (
              !/^[a-f0-9]{64}$/i.test(preimages[0]) ||
              (await sha256Hex(
                Uint8Array.from(preimages[0].match(/../g), (b) =>
                  parseInt(b, 16),
                ),
              )) !== invoice.paymentHash
            )
              throw new Error("Preimage non corrispondente.");
          }
          const result = {
            id: receipt.id,
            recipient,
            sender: request.pubkey,
            eventId: targetId,
            address,
            millisats: invoice.millisats,
            paymentHash: invoice.paymentHash,
            comment: request.content,
          };
          valid.set(receipt.id, result);
          if (valid.size > 1000) valid.delete(valid.keys().next().value);
          errors.delete(receipt.id);
          return result;
        } catch (err) {
          errors.set(receipt.id, err.message);
          if (errors.size > 1000) errors.delete(errors.keys().next().value);
          return null;
        } finally {
          release();
          queueMicrotask(() => {
            pending.delete(receipt.id);
            onChange();
          });
        }
      })();
      pending.set(receipt.id, job);
      return job;
    },
    total({ eventId, recipient, address } = {}) {
      const seen = new Set();
      let millisats = 0n,
        count = 0;
      for (const value of valid.values()) {
        if (isDeleted(value.id)) continue;
        if (
          (eventId && value.eventId !== eventId) ||
          (recipient && value.recipient !== recipient) ||
          (address && value.address !== address) ||
          seen.has(value.paymentHash)
        )
          continue;
        seen.add(value.paymentHash);
        millisats += BigInt(value.millisats);
        count++;
      }
      return {
        millisats: String(millisats),
        sats: (millisats / 1000n).toLocaleString("it-IT"),
        count,
      };
    },
    retry(receipt) {
      errors.delete(receipt.id);
      return this.validate(receipt);
    },
  };
}
