// Persistent sign-in: what is remembered between page loads so the signer link survives
// reloads, back/forward-cache restores, relay changes and tab restarts.
//
// What is stored is deliberately small and never contains the account's private key:
//   - NIP-07 extension:  { kind: "nip07", identity }  (the extension keeps the key)
//   - NIP-46 remote:     { kind: "nip46", identity, clientKey, bunker: { pubkey, relays } }
//     `clientKey` is the throw-away key of THIS browser used to talk to the signer, not the account key.
//     The signer can revoke it at any time, and "Disconnect" removes it from this browser.
import { secureRelay } from "./relay-directory.js";

export const SESSION_KEY = "outkast-session-v1";
const HEX = /^[a-f0-9]{64}$/;

function storage() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

// Returns a normalised record or null. Anything malformed is treated as "no session".
export function parseSession(raw) {
  let value;
  try {
    value = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (!value || value.v !== 1 || !HEX.test(value.identity || "")) return null;
  if (value.kind === "nip07") return { v: 1, kind: "nip07", identity: value.identity };
  if (value.kind === "nip46") {
    const relays = Array.isArray(value.bunker?.relays)
      ? [...new Set(value.bunker.relays.map(secureRelay).filter(Boolean))].slice(0, 4)
      : [];
    if (!HEX.test(value.clientKey || "") || !HEX.test(value.bunker?.pubkey || "") || !relays.length) return null;
    return {
      v: 1,
      kind: "nip46",
      identity: value.identity,
      clientKey: value.clientKey,
      bunker: { pubkey: value.bunker.pubkey, relays },
    };
  }
  return null;
}

export function loadSession() {
  const store = storage();
  if (!store) return null;
  try {
    const session = parseSession(store.getItem(SESSION_KEY));
    // A record that cannot be understood would only block every future start: drop it.
    if (!session && store.getItem(SESSION_KEY) !== null) store.removeItem(SESSION_KEY);
    return session;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  const clean = parseSession({ v: 1, ...session });
  if (!clean) throw new Error("Sessione non valida.");
  try {
    storage()?.setItem(SESSION_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false; // private mode / quota: the session simply stays in memory
  }
}

export function clearSession() {
  try {
    storage()?.removeItem(SESSION_KEY);
  } catch {
    /* nothing to clear */
  }
}
