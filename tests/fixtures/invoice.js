// Structurally valid invoices with zeroed signatures. Only for mocked wallets;
// the production wallet is responsible for cryptographic invoice verification.
import { bech32 } from "@scure/base";
import { createHash } from "node:crypto";
const words = (value) => {
  let n = BigInt(value),
    out = [];
  do {
    out.unshift(Number(n % 32n));
    n /= 32n;
  } while (n);
  return out;
};
const bytes = (hex) =>
  Uint8Array.from(hex.match(/../g), (b) => parseInt(b, 16));
const tagged = (type, data) => [
  type,
  data.length >> 5,
  data.length & 31,
  ...data,
];
export const preimage = "ab".repeat(32);
export function invoiceFixture({
  amount = 21000,
  descriptionHash,
  now = Math.floor(Date.now() / 1000),
  expiry = 3600,
} = {}) {
  const timestamp = words(now);
  while (timestamp.length < 7) timestamp.unshift(0);
  const hash = createHash("sha256").update(bytes(preimage)).digest("hex");
  const tags = [
    ...tagged(1, bech32.toWords(bytes(hash))),
    ...tagged(6, words(expiry)),
  ];
  if (descriptionHash)
    tags.push(...tagged(23, bech32.toWords(bytes(descriptionHash))));
  else
    tags.push(
      ...tagged(13, bech32.toWords(new TextEncoder().encode("test invoice"))),
    );
  return bech32.encode(
    "lnbc" + BigInt(amount) * 10n + "p",
    [...timestamp, ...tags, ...Array(104).fill(0)],
    5000,
  );
}
