import * as nip46 from "nostr-tools/nip46";
import { generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { SimplePool } from "nostr-tools/pool";
import { secureRelay } from "./relay-directory.js";
import { SIGNABLE_KINDS } from "./signer.js";
import { safeWebUrl } from "../lib/safe-url.js";
import { guardedWebSocket } from "./guarded-socket.js";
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
  function adapt(remote) {
    return {
      getPublicKey: () => remote.getPublicKey(),
      signEvent: (e) => remote.signEvent(e),
      nip44: {
        encrypt: (p, s) => remote.nip44Encrypt(p, s),
        decrypt: (p, s) => remote.nip44Decrypt(p, s),
      },
      nip04: {
        encrypt: (p, s) => remote.nip04Encrypt(p, s),
        decrypt: (p, s) => remote.nip04Decrypt(p, s),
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
    return { identity, signer: adapt(remote) };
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
          SIGNABLE_KINDS.map((k) => "sign_event:" + k)
            .concat("nip44_encrypt", "nip44_decrypt", "nip04_decrypt")
            .join(","),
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
        perms: SIGNABLE_KINDS.map((k) => "sign_event:" + k).concat(
          "nip44_encrypt",
          "nip44_decrypt",
          "nip04_decrypt",
        ),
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
