import { getEventHash } from "nostr-tools/pure";
import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
export const SIGNABLE_KINDS = [
  0, 1, 3, 5, 6, 7, 13, 1018, 1068, 1111, 4550, 9734, 10000, 10002, 10003,
  10004, 10030, 10050, 22242, 24242, 30023, 30030, 34550,
];
export function guardSigner(raw, identity, isCurrent) {
  const current = () => {
    if (!isCurrent()) throw new Error("Sessione cambiata.");
  };
  const crypt = (namespace) =>
    raw[namespace]
      ? {
          encrypt: async (p, s) => {
            current();
            const r = await raw[namespace].encrypt(p, s);
            current();
            return r;
          },
          decrypt: async (p, s) => {
            current();
            const r = await raw[namespace].decrypt(p, s);
            current();
            return r;
          },
        }
      : undefined;
  return {
    getPublicKey: async () => identity,
    nip44: crypt("nip44"),
    nip04: crypt("nip04"),
    async signEvent(template) {
      current();
      const expected = JSON.parse(
        JSON.stringify({ ...template, pubkey: identity }),
      );
      if (
        (template.pubkey && template.pubkey !== identity) ||
        !SIGNABLE_KINDS.includes(expected.kind)
      )
        throw new Error("Richiesta di firma non consentita.");
      const hash = getEventHash(expected);
      const result = await raw.signEvent(JSON.parse(JSON.stringify(expected)));
      current();
      const signed = JSON.parse(JSON.stringify(result));
      if (
        !verifyEvent(signed) ||
        signed.pubkey !== identity ||
        signed.id !== hash
      )
        throw new Error(
          "Il signer ha restituito un evento diverso da quello richiesto.",
        );
      return signed;
    },
  };
}
