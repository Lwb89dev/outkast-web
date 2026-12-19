import { remoteJson } from "../lib/remote-json.js";
import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
import { bech32 } from "@scure/base";
import { lightningEndpoint } from "./zaps.js";
import { inspectInvoice, sha256Hex } from "./invoices.js";
const tags = (e, k) => e.tags.filter((t) => t[0] === k).map((t) => t[1]);
// Problems no retry can fix. Anything else (a relay that did not return the zapped note yet, a profile not loaded,
// a Lightning provider that timed out) is retried later instead of hiding the zap for the rest of the session.
const PERMANENT = /Payment hash|Firma|incompleta|Richiesta zap|corrispondente|Importo|Preimage|fattura|Fattura|invoice|Invoice|ambiguo|non autorizzato|Provider non compatibile|non è firmata/;
const RETRY_AFTER_MS = 90_000;
const MAX_ATTEMPTS = 3;

/**
 * Checks a zap receipt with nothing but its own bytes: both signatures, one recipient on both sides, the same zapped
 * object, the amount, and that the invoice commits to the signed zap request (description hash). What it cannot tell
 * offline is whether the recipient's Lightning provider issued it: anybody can sign a 9735, so the result is a
 * claim ("unverified") until validate() has also checked the provider.
 */
export async function inspectZapReceipt(receipt) {
  if (receipt.kind !== 9735 || !verifyEvent(receipt))
    throw new Error("Firma della ricevuta non valida.");
  const descriptions = tags(receipt, "description"),
    invoices = tags(receipt, "bolt11");
  if (descriptions.length !== 1 || invoices.length !== 1)
    throw new Error("Ricevuta zap incompleta.");
  let request;
  try {
    request = JSON.parse(descriptions[0]);
  } catch {
    throw new Error("Richiesta zap non valida.");
  }
  if (request?.kind !== 9734 || !verifyEvent(request))
    throw new Error("Richiesta zap non valida.");
  const recipients = tags(request, "p");
  if (
    recipients.length !== 1 ||
    tags(receipt, "p").length !== 1 ||
    tags(receipt, "p")[0] !== recipients[0]
  )
    throw new Error("Destinatario della ricevuta non corrispondente.");
  for (const k of ["e", "a"]) {
    const a = tags(request, k),
      b = tags(receipt, k);
    if (a.length > 1 || b.length !== a.length || a.some((v, i) => v !== b[i]))
      throw new Error("Oggetto dello zap non corrispondente.");
  }
  if (
    tags(receipt, "P").length &&
    (tags(receipt, "P").length !== 1 || tags(receipt, "P")[0] !== request.pubkey)
  )
    throw new Error("Mittente non corrispondente.");
  const amounts = tags(request, "amount");
  if (amounts.length > 1 || (amounts.length === 1 && !/^\d+$/.test(amounts[0])))
    throw new Error("Importo non valido.");
  const hash = await sha256Hex(new TextEncoder().encode(descriptions[0]));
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
      (await sha256Hex(Uint8Array.from(preimages[0].match(/../g), (b) => parseInt(b, 16)))) !== invoice.paymentHash
    )
      throw new Error("Preimage non corrispondente.");
  }
  return {
    id: receipt.id,
    recipient: recipients[0],
    sender: request.pubkey,
    eventId: tags(request, "e")[0],
    address: tags(request, "a")[0],
    millisats: invoice.millisats,
    paymentHash: invoice.paymentHash,
    comment: request.content,
    lnurl: tags(request, "lnurl"),
    verified: false,
  };
}

export function createZapValidator({
  getProfile,
  getTarget,
  fetchImpl = fetch,
  onChange = () => {},
  isDeleted = () => false,
  // How a transient failure is tried again; main.js routes it through its privacy gate.
  retryLater = (receipt, delay) => setTimeout(() => api.validate(receipt), delay).unref?.(),
}) {
  const valid = new Map(),
    claims = new Map(),
    errors = new Map(),
    pending = new Map(),
    attempts = new Map(),
    retryAt = new Map(),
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
  const bounded = (map, max) => {
    if (map.size > max) map.delete(map.keys().next().value);
  };
  const api = {
    valid,
    claims,
    errors,
    /** The provider-verified zap, else the offline-checked claim, else null. */
    get(id) {
      return valid.get(id) || claims.get(id) || null;
    },
    /** Offline checks only: never contacts a relay or a Lightning provider. */
    async inspect(receipt) {
      if (valid.has(receipt.id)) return valid.get(receipt.id);
      if (claims.has(receipt.id)) return claims.get(receipt.id);
      try {
        const claim = await inspectZapReceipt(receipt);
        claims.set(receipt.id, claim);
        bounded(claims, 2000);
        onChange();
        return claim;
      } catch (err) {
        errors.set(receipt.id, err.message);
        bounded(errors, 1000);
        return null;
      }
    },
    async validate(receipt) {
      if (valid.has(receipt.id)) return valid.get(receipt.id);
      if (pending.has(receipt.id)) return pending.get(receipt.id);
      if (errors.has(receipt.id)) {
        // A transient failure is tried again after a pause, a few times; a proof that does not hold never is.
        if (!retryAt.has(receipt.id) || retryAt.get(receipt.id) > Date.now()) return null;
        errors.delete(receipt.id);
      }
      // Bounds the work a flood of receipts can queue; whatever is left out is picked up by a later call.
      if (pending.size >= 256) return null;
      const job = (async () => {
        await acquire();
        try {
          const claim = await inspectZapReceipt(receipt);
          claims.set(receipt.id, claim);
          bounded(claims, 2000);
          const recipient = claim.recipient;
          if (claim.eventId || claim.address) {
            const target = await getTarget(claim.eventId, claim.address);
            if (!target) throw new Error("Contenuto dello zap non ancora trovato.");
            if (target.pubkey !== recipient && !target.tags.some((t) => t[0] === "zap" && t[1] === recipient))
              throw new Error("Destinatario non autorizzato per questo contenuto.");
          }
          const profile = await getProfile(recipient),
            endpoint = lightningEndpoint(profile);
          let provider = providers.get(endpoint.href);
          if (!provider || provider.expires < Date.now()) {
            const data = await remoteJson(endpoint, { fetchImpl });
            if (data.allowsNostr !== true || !/^[a-f0-9]{64}$/.test(data.nostrPubkey || ""))
              throw new Error("Provider non compatibile.");
            provider = { key: data.nostrPubkey, expires: Date.now() + 300000 };
            providers.set(endpoint.href, provider);
            bounded(providers, 256);
          }
          if (receipt.pubkey !== provider.key)
            throw new Error("La ricevuta non è firmata dal provider del destinatario.");
          const expectedLnurl = bech32.encode(
            "lnurl",
            bech32.toWords(new TextEncoder().encode(endpoint.href)),
            2000,
          );
          if (
            claim.lnurl.length > 1 ||
            (claim.lnurl.length === 1 && claim.lnurl[0].toLowerCase() !== expectedLnurl.toLowerCase())
          )
            throw new Error("LNURL non corrispondente.");
          const { lnurl, ...rest } = claim;
          const result = { ...rest, verified: true };
          valid.set(receipt.id, result);
          bounded(valid, 1000);
          errors.delete(receipt.id);
          retryAt.delete(receipt.id);
          attempts.delete(receipt.id);
          return result;
        } catch (err) {
          errors.set(receipt.id, err.message);
          bounded(errors, 1000);
          const tries = (attempts.get(receipt.id) || 0) + 1;
          attempts.set(receipt.id, tries);
          bounded(attempts, 1000);
          if (!PERMANENT.test(err.message || "") && tries < MAX_ATTEMPTS) {
            const delay = RETRY_AFTER_MS * tries;
            retryAt.set(receipt.id, Date.now() + delay);
            bounded(retryAt, 1000);
            retryLater(receipt, delay + 50);
          } else retryAt.delete(receipt.id);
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
      retryAt.delete(receipt.id);
      attempts.delete(receipt.id);
      return this.validate(receipt);
    },
  };
  return api;
}
