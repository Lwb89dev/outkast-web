import { remoteJson } from "../lib/remote-json.js";
import { publicNetworkUrl } from "../lib/safe-url.js";
import { bech32 } from "@scure/base";
import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
import { inspectInvoice, sha256Hex } from "./invoices.js";
function https(value) {
  const u = new URL(value);
  if (!publicNetworkUrl(u.href))
    throw new Error("Endpoint Lightning HTTPS non valido.");
  return u;
}
export function lightningEndpoint(profile) {
  if (typeof profile.lud16 === "string" && profile.lud16.includes("@")) {
    const [name, domain, ...extra] = profile.lud16.split("@");
    if (!name || !domain || extra.length || /[/?#:@]/.test(domain))
      throw new Error("Indirizzo Lightning non valido.");
    return https(
      "https://" + domain + "/.well-known/lnurlp/" + encodeURIComponent(name),
    );
  }
  if (typeof profile.lud06 === "string") {
    const decoded = bech32.decode(profile.lud06, 2000);
    if (decoded.prefix !== "lnurl") throw new Error("LNURL non valido.");
    return https(new TextDecoder().decode(bech32.fromWords(decoded.words)));
  }
  throw new Error("Questo profilo non ha un indirizzo Lightning.");
}
export async function requestZap({
  profile,
  recipient,
  note,
  sats,
  comment = "",
  relays,
  identity,
  signEvent,
  isCurrent,
  fetchImpl = fetch,
  signal,
}) {
  if (
    !Number.isSafeInteger(sats) ||
    sats <= 0 ||
    !Number.isSafeInteger(sats * 1000)
  )
    throw new Error("Inserisci un importo intero positivo in satoshi.");
  if (note?.tags.some((t) => t[0] === "zap"))
    throw new Error(
      "Gli zap con destinatari multipli non sono ancora supportati.",
    );
  const amount = sats * 1000,
    endpoint = lightningEndpoint(profile);
  const get = async (url) => {
    const data = await remoteJson(url, { fetchImpl, signal });
    if (data.status === "ERROR")
      throw new Error(
        typeof data.reason === "string"
          ? data.reason.slice(0, 300)
          : "Richiesta Lightning rifiutata.",
      );
    return data;
  };
  const metadata = await get(endpoint);
  if (
    metadata.tag !== "payRequest" ||
    metadata.allowsNostr !== true ||
    !/^[a-f0-9]{64}$/.test(metadata.nostrPubkey || "")
  )
    throw new Error("Il servizio Lightning non supporta gli zap Nostr.");
  if (
    !Number.isSafeInteger(metadata.minSendable) ||
    !Number.isSafeInteger(metadata.maxSendable) ||
    amount < metadata.minSendable ||
    amount > metadata.maxSendable
  )
    throw new Error("Importo fuori dai limiti del destinatario.");
  const callback = https(metadata.callback),
    lnurl = bech32.encode(
      "lnurl",
      bech32.toWords(new TextEncoder().encode(endpoint.href)),
      2000,
    );
  const tags = [
    ["p", recipient],
    ["amount", String(amount)],
    ["lnurl", lnurl],
    // Only public relays go to a third party; a relay on this machine is nobody else's business.
    ["relays", ...relays.filter((r) => /^wss:\/\//i.test(r))],
  ];
  if (note) tags.push(["e", note.id], ["k", String(note.kind)]);
  const request = await signEvent({
    kind: 9734,
    created_at: Math.floor(Date.now() / 1000),
    pubkey: identity,
    tags,
    content: comment,
  });
  if (!isCurrent() || request.pubkey !== identity || !verifyEvent(request))
    throw new Error("Sessione cambiata.");
  const serialized = JSON.stringify(request);
  callback.searchParams.set("nostr", serialized);
  callback.searchParams.set("amount", String(amount));
  callback.searchParams.set("lnurl", lnurl);
  const response = await get(callback);
  if (typeof response.pr !== "string") throw new Error("Fattura non ricevuta.");
  const descriptionHash = await sha256Hex(new TextEncoder().encode(serialized));
  const invoice = inspectInvoice(response.pr, { amount, descriptionHash });
  if (!isCurrent()) throw new Error("Sessione cambiata.");
  return {
    ...invoice,
    request,
    recipient,
    receiptSigner: metadata.nostrPubkey,
  };
}
