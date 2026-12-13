// Persistent sign-in: what is remembered between page loads so the signer link survives
// reloads, back/forward-cache restores, relay changes and tab restarts.
//
// Several accounts can stay signed in at once. `outkast-session-v1` is always the ACTIVE one (what a reload resumes,
// and what the rest of the app has always read); `outkast-accounts-v1` lists every remembered account, the active one included.
//
// What is stored is deliberately small and never contains the account's private key:
//   - NIP-07 extension:  { kind: "nip07", identity }  (the extension keeps the key)
//   - NIP-46 remote:     { kind: "nip46", identity, clientKey, bunker: { pubkey, relays } }
//     `clientKey` is the throw-away key of THIS browser used to talk to the signer, not the account key.
//     The signer can revoke it at any time, and "Disconnect" removes it from this browser.
import { secureRelay } from "./relay-directory.js";

export const SESSION_KEY = "outkast-session-v1";
export const ACCOUNTS_KEY = "outkast-accounts-v1";
// A generous bound, not a design limit: it keeps the list, the profile lookups and the menu small.
export const MAX_ACCOUNTS = 12;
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

function readAccounts() {
  const store = storage();
  if (!store) return [];
  try {
    const list = JSON.parse(store.getItem(ACCOUNTS_KEY) || "[]");
    const seen = new Set();
    const out = [];
    for (const raw of Array.isArray(list) ? list : []) {
      const account = parseSession(raw);
      if (account && !seen.has(account.identity)) {
        seen.add(account.identity);
        out.push(account);
      }
    }
    return out.slice(0, MAX_ACCOUNTS);
  } catch {
    return [];
  }
}

// Every remembered account, in the order they were added. The active session always counts as one, so an install
// that only ever had a single session (or a list that lost it) still shows it.
export function loadAccounts() {
  const list = readAccounts();
  const active = loadSession();
  if (active && !list.some((a) => a.identity === active.identity)) list.push(active);
  return list.slice(0, MAX_ACCOUNTS);
}

// Remembers the session and makes it the active one. Returns false when the browser refuses to store it.
export function saveSession(session) {
  const clean = parseSession({ v: 1, ...session });
  if (!clean) throw new Error("Sessione non valida.");
  try {
    const store = storage();
    if (!store) return true;
    const list = loadAccounts();
    const at = list.findIndex((a) => a.identity === clean.identity);
    if (at >= 0) list[at] = clean;
    else list.push(clean);
    // Past the bound the oldest account that is not this one makes room.
    while (list.length > MAX_ACCOUNTS) list.splice(list.findIndex((a) => a.identity !== clean.identity), 1);
    store.setItem(ACCOUNTS_KEY, JSON.stringify(list));
    store.setItem(SESSION_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false; // private mode / quota: the session simply stays in memory
  }
}

// Makes an already remembered account the active one. Null when it is not remembered.
export function activateAccount(identity) {
  const account = loadAccounts().find((a) => a.identity === identity);
  if (!account) return null;
  try {
    storage()?.setItem(SESSION_KEY, JSON.stringify(account));
  } catch {
    /* it stays active in memory only */
  }
  return account;
}

// Forgets one account. When it is the active one, nothing is left active.
export function forgetAccount(identity) {
  const store = storage();
  if (!store) return;
  try {
    const rest = loadAccounts().filter((a) => a.identity !== identity);
    store.setItem(ACCOUNTS_KEY, JSON.stringify(rest));
    if (loadSession()?.identity === identity) store.removeItem(SESSION_KEY);
  } catch {
    /* nothing to clear */
  }
}

// Nothing is active any more, but every account stays remembered. For an extension that is momentarily on another
// account: the saved one is not lost, it just is not resumed until the person connects again.
export function suspendSession() {
  try {
    // Make sure the active account is in the list before it stops being the active one.
    const active = loadSession();
    if (active) storage()?.setItem(ACCOUNTS_KEY, JSON.stringify(loadAccounts()));
    storage()?.removeItem(SESSION_KEY);
  } catch {
    /* nothing to clear */
  }
}

// Forgets the active account (sign-out, or a signer that no longer accepts it). Others stay remembered.
export function clearSession() {
  const active = loadSession();
  if (active) forgetAccount(active.identity);
  else
    try {
      storage()?.removeItem(SESSION_KEY);
    } catch {
      /* nothing to clear */
    }
}
