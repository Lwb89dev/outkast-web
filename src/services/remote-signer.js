import * as nip46 from "nostr-tools/nip46";
import { generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { SimplePool } from "nostr-tools/pool";
import { bytesToHex, hexToBytes } from "nostr-tools/utils";
import { secureRelay } from "./relay-directory.js";
import { SIGNABLE_KINDS } from "./signer.js";
import { safeWebUrl } from "../lib/safe-url.js";
import { guardedWebSocket } from "./guarded-socket.js";
const PERMISSION_LIST = SIGNABLE_KINDS.map((k) => "sign_event:" + k).concat(
  "nip44_encrypt",
  "nip44_decrypt",
  "nip04_decrypt",
);
const PERMISSIONS = PERMISSION_LIST.join(",");
const RESTORE_WAIT = 20000;
export function parseBunker(value) {
  const u = new URL(value);
  const relays = u.searchParams.getAll("relay").map(secureRelay);
  if (
    u.protocol !== "bunker:" ||
    !/^[a-f0-9]{64}$/.test(u.hostname) ||
    u.username ||
    u.password ||
    u.hash ||
    !relays.length ||
    relays.length > 4 ||
    relays.some((r) => !r)
  )
    throw new Error(
      "Inserisci un URI bunker:// valido con uno-quattro relay wss://.",
    );
  return {
    pubkey: u.hostname,
    relays: [...new Set(relays)],
    secret: u.searchParams.get("secret"),
  };
}
export function createRemoteSession({
  onAuth = () => {},
  Bunker = nip46.BunkerSigner,
  makePool = () =>
    new SimplePool({ websocketImplementation: guardedWebSocket() }),
} = {}) {
  let key = null,
    pointer = null,
    rpc = null,
    pool = null,
    abort = null,
    generation = 0,
    pairingTimer = null;
  function params() {
    const token = generation;
    return {
      pool,
      timeout: 45000,
      authTimeout: 180000,
      onauth: (url) => {
        if (token !== generation) return;
        const safe = safeWebUrl(url, { httpsOnly: true });
        if (safe) onAuth(safe);
        else onAuth(null);
      },
    };
  }
  // The channel to the signer is a relay subscription: it can drop (sleeping laptop, relay restart,
  // flaky mobile network) without the signer itself going anywhere. A request that fails only because
  // the channel was closed is therefore retried once on a freshly opened channel. Timeouts are not
  // retried: the signer may still be waiting for the person to approve, and asking again would stack prompts.
  const CHANNEL_DOWN = /subscription to the remote signer was closed|signer was closed|not open anymore|failed to send/i;
  let reopening = null;
  function reopen(token) {
    if (token !== generation || !key || !rpc?.bp) return Promise.reject(new Error("Connessione annullata."));
    reopening ||= (async () => {
      const old = rpc;
      const next = Bunker.fromBunker(key, { pubkey: old.bp.pubkey, relays: [...old.bp.relays] }, params());
      rpc = next;
      old?.close().catch(() => {});
    })().finally(() => {
      reopening = null;
    });
    return reopening;
  }
  function adapt(token) {
    const call = async (run) => {
      try {
        return await run(rpc);
      } catch (err) {
        if (token !== generation || !CHANNEL_DOWN.test(String(err?.message))) throw err;
        await reopen(token);
        return run(rpc);
      }
    };
    return {
      getPublicKey: () => call((r) => r.getPublicKey()),
      signEvent: (e) => call((r) => r.signEvent(e)),
      nip44: {
        encrypt: (p, s) => call((r) => r.nip44Encrypt(p, s)),
        decrypt: (p, s) => call((r) => r.nip44Decrypt(p, s)),
      },
      nip04: {
        encrypt: (p, s) => call((r) => r.nip04Encrypt(p, s)),
        decrypt: (p, s) => call((r) => r.nip04Decrypt(p, s)),
      },
    };
  }
  async function finish(remote, token) {
    if (token !== generation) {
      await remote.close();
      throw new Error("Connessione annullata.");
    }
    rpc = remote;
    const identity = await remote.getPublicKey();
    if (!/^[a-f0-9]{64}$/.test(identity))
      throw new Error(
        "Il signer non ha restituito una chiave pubblica valida.",
      );
    if (token !== generation) throw new Error("Connessione annullata.");
    return { identity, signer: adapt(token) };
  }
  return {
    async logout() {
      const token = generation,
        old = rpc;
      let timer;
      try {
        if (old)
          await Promise.race([
            old.logout(),
            new Promise((resolve) => {
              timer = setTimeout(resolve, 2000);
            }),
          ]);
      } catch {
        /* Revocation can also be performed in the remote signer. */
      } finally {
        clearTimeout(timer);
        if (token === generation) this.close();
      }
    },
    close() {
      generation++;
      clearTimeout(pairingTimer);
      pairingTimer = null;
      abort?.abort();
      abort = null;
      const old = rpc;
      rpc = null;
      if (old) old.close().catch(() => {});
      pool?.destroy();
      pool = null;
      key?.fill(0);
      key = null;
      reopening = null;
    },
    async connect(value) {
      const pointer = parseBunker(value);
      this.close();
      const token = generation;
      key = generateSecretKey();
      pool = makePool();
      try {
        const remote = Bunker.fromBunker(key, pointer, params());
        rpc = remote;
        await remote.sendRequest("connect", [
          pointer.pubkey,
          pointer.secret || "",
          PERMISSIONS,
          JSON.stringify({ name: "OUTKAST" }),
        ]);
        const result = await finish(remote, token);
        try {
          await remote.switchRelays();
        } catch {
          /* Older signers may not implement switch_relays. */
        }
        return result;
      } catch (err) {
        if (token === generation) this.close();
        throw err;
      }
    },
    // What must be remembered to resume this session after a reload (see session-store.js).
    snapshot() {
      if (!key || !rpc?.bp) return null;
      return {
        clientKey: bytesToHex(key),
        bunker: { pubkey: rpc.bp.pubkey, relays: [...rpc.bp.relays] },
      };
    },
    // Resume a saved session with the same client key: the signer already trusts it, so no secret and
    // no approval are needed. Resolves with the identity the signer reports; the caller compares it.
    async restore(saved) {
      this.close();
      const token = generation;
      const relays = (saved.bunker?.relays || []).map(secureRelay);
      if (!relays.length || relays.some((u) => !u) || relays.length > 4)
        throw new Error("Sessione del signer non valida.");
      key = hexToBytes(saved.clientKey);
      pool = makePool();
      try {
        const remote = Bunker.fromBunker(key, { pubkey: saved.bunker.pubkey, relays }, params());
        rpc = remote;
        // A signer that is offline must not keep the page waiting for the full request timeout.
        const within = (promise) => {
          let timer;
          return Promise.race([
            promise,
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error("Il signer non risponde.")), RESTORE_WAIT);
            }),
          ]).finally(() => clearTimeout(timer));
        };
        try {
          return await within(finish(remote, token));
        } catch (err) {
          if (token !== generation) throw err;
          // Some signers want the client to announce itself again after a restart. No secret: if the
          // signer has forgotten this client it will refuse and the person re-pairs.
          await within(remote.sendRequest("connect", [saved.bunker.pubkey, "", PERMISSIONS]));
          return await within(finish(remote, token));
        }
      } catch (err) {
        if (token === generation) this.close();
        throw err;
      }
    },
    pairing(relayValues) {
      this.close();
      const token = generation;
      const relays = relayValues.map(secureRelay);
      if (!relays.length || relays.length > 4 || relays.some((u) => !u))
        throw new Error("Configura da uno a quattro relay wss://.");
      key = generateSecretKey();
      pool = makePool();
      abort = new AbortController();
      const controller = abort;
      pairingTimer = setTimeout(() => controller.abort(), 180000);
      const uri = nip46.createNostrConnectURI({
        clientPubkey: getPublicKey(key),
        relays,
        secret: crypto.randomUUID(),
        name: "OUTKAST",
        perms: PERMISSION_LIST,
      });
      const result = Bunker.fromURI(key, uri, params(), abort.signal)
        .then((r) => {
          if (token === generation) {
            clearTimeout(pairingTimer);
            pairingTimer = null;
          }
          return finish(r, token);
        })
        .catch((err) => {
          if (token === generation) this.close();
          throw err;
        });
      return { uri, result };
    },
  };
}
