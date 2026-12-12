import { decode } from "light-bolt11-decoder";
export function inspectInvoice(
  value,
  {
    now = Math.floor(Date.now() / 1000),
    amount,
    descriptionHash,
    allowExpired = false,
  } = {},
) {
  const invoice = value.trim().replace(/^lightning:/i, "");
  let decoded;
  try {
    decoded = decode(invoice);
  } catch {
    throw new Error("Fattura BOLT11 non valida.");
  }
  const field = (name) => decoded.sections.find((s) => s.name === name)?.value;
  const millisats = field("amount");
  if (!millisats || BigInt(millisats) <= 0n)
    throw new Error("Serve una fattura con importo specificato.");
  const expires = Number(field("timestamp")) + Number(field("expiry") ?? 3600);
  if (!Number.isFinite(expires) || (!allowExpired && expires <= now))
    throw new Error("La fattura è scaduta.");
  if (amount !== undefined && BigInt(millisats) !== BigInt(amount))
    throw new Error("L’importo della fattura non corrisponde alla richiesta.");
  if (descriptionHash && field("description_hash") !== descriptionHash)
    throw new Error("La fattura non corrisponde alla richiesta di zap.");
  const paymentHash = field("payment_hash");
  if (!/^[a-f0-9]{64}$/.test(paymentHash || ""))
    throw new Error("Payment hash non valido.");
  const ms = BigInt(millisats);
  const whole = (ms / 1000n).toLocaleString("it-IT");
  const fractional = (ms % 1000n)
    .toString()
    .padStart(3, "0")
    .replace(/0+$/, "");
  return {
    invoice,
    millisats: String(millisats),
    sats: whole + (fractional ? "," + fractional : ""),
    expires,
    paymentHash,
    description: field("description") || "",
  };
}
export async function sha256Hex(bytes) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
