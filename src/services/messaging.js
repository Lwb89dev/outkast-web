import { BoundedMap, BoundedSet } from "../lib/bounded-collections.js";
import { getEventHash } from "nostr-tools/pure";
import * as nip59 from "nostr-tools/nip59";
import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
import { eventWithinLimits } from "../lib/event-verification.js";
import { createPager } from "./pager.js";
import { secureRelay } from "./relay-directory.js";

export function publicKey(value, nip19) {
  if (/^[a-f0-9]{64}$/.test(value)) return value;
  const decoded = nip19.decode(value.replace(/^nostr:/, ""));
  const key =
    decoded.type === "npub"
      ? decoded.data
      : decoded.type === "nprofile"
        ? decoded.data.pubkey
        : null;
  if (!key || !/^[a-f0-9]{64}$/.test(key))
    throw new Error("Inserisci un npub valido.");
  return key;
}

export function validateRumor(seal, rumor, recipient) {
  if (
    !verifyEvent(seal) ||
    seal.kind !== 13 ||
    seal.tags.length ||
    rumor.sig ||
    rumor.pubkey !== seal.pubkey ||
    rumor.kind !== 14 ||
    typeof rumor.content !== "string" ||
    !Array.isArray(rumor.tags)
  )
    throw new Error("Messaggio non valido.");
  if (!eventWithinLimits(rumor)) throw new Error("Messaggio fuori dai limiti consentiti.");
  if (rumor.id !== getEventHash(rumor))
    throw new Error("Identificatore del messaggio non valido.");
  const participants = new Set([
    rumor.pubkey,
    ...rumor.tags.filter((t) => t[0] === "p").map((t) => t[1]),
  ]);
  if (!participants.has(recipient) || participants.size > 2)
    throw new Error("Conversazione non supportata.");
  return rumor;
}

export function createMessaging({
  pool,
  getRelays,
  getIdentity,
  getSigner,
  onChange,
  isBlocked = () => false,
}) {
  let subscription = null,
    generation = 0,
    owner = null,
    pager = null;
  let decryptQueue = Promise.resolve();
  const queued = new Set();
  const messages = new BoundedMap(2000),
    wrapped = new BoundedMap(2000),
    processed = new BoundedSet(4000),
    processing = new Set(),
    failed = new BoundedMap(500),
    outbox = new BoundedMap(100),
    read = new BoundedSet(4000);
  const current = (token, identity) =>
    token === generation && identity === getIdentity();
  function changed() {
    onChange();
  }
  async function inbox(key) {
    const events = await pool.querySync(getRelays(), {
      kinds: [10050],
      authors: [key],
      limit: 1,
    });
    const latest = events.sort((a, b) => b.created_at - a.created_at)[0];
    return [
      ...new Set(
        (latest?.tags || [])
          .filter((t) => t[0] === "relay")
          .map((t) => secureRelay(t[1]))
          .filter(Boolean),
      ),
    ].slice(0, 10);
  }
  async function receive(event, token, identity) {
    if (
      !current(token, identity) ||
      processed.has(event.id) ||
      processing.has(event.id)
    )
      return;
    wrapped.set(event.id, event);
    pager?.remember(event);
    processing.add(event.id);
    try {
      if (event.content.length > 100000)
        throw new Error("Messaggio troppo grande.");
      const signer = getSigner();
      const seal = JSON.parse(
        await signer.nip44.decrypt(event.pubkey, event.content),
      );
      if (!current(token, identity)) return;
      if (!verifyEvent(seal) || seal.kind !== 13)
        throw new Error("Sigillo non valido.");
      const rumor = validateRumor(
        seal,
        JSON.parse(await signer.nip44.decrypt(seal.pubkey, seal.content)),
        identity,
      );
      if (!current(token, identity)) return;
      if (isBlocked(rumor.pubkey)) {
        processed.add(event.id);
        return;
      }
      messages.set(rumor.id, rumor);
      processed.add(event.id);
      failed.delete(event.id);
    } catch (err) {
      if (current(token, identity))
        failed.set(event.id, err.message || "Decifratura non riuscita.");
    } finally {
      if (current(token, identity)) {
        processing.delete(event.id);
        changed();
      }
    }
  }
  function enqueue(event, token, identity) {
    // Each inbox relay can return a different page of 100 wraps while the signer
    // is still decrypting the first one. Bound the backlog to the message cache.
    if (
      !current(token, identity) ||
      queued.size >= 2000 ||
      queued.has(event.id) ||
      processed.has(event.id) ||
      failed.has(event.id)
    )
      return Promise.resolve();
    queued.add(event.id);
    const job = decryptQueue
      .then(() => receive(event, token, identity))
      .finally(() => {
        if (current(token, identity)) queued.delete(event.id);
      });
    decryptQueue = job.catch(() => {});
    return job;
  }
  function peerFor(message) {
    return message.pubkey === getIdentity()
      ? message.tags.find((t) => t[0] === "p" && t[1] !== getIdentity())?.[1] ||
          getIdentity()
      : message.pubkey;
  }
  async function attempt(job) {
    const token = generation,
      identity = getIdentity();
    if (job.owner !== identity) throw new Error("Sessione cambiata.");
    if (job.busy) throw new Error("Invio già in corso.");
    job.busy = true;
    job.status = "sending";
    changed();
    try {
      if (!job.copies) {
        const signer = getSigner();
        const copies = [];
        for (const recipient of new Set([job.recipient, identity])) {
          const urls = await inbox(recipient);
          if (!current(token, identity)) throw new Error("Sessione cambiata.");
          if (!urls.length)
            throw new Error(
              "Inbox non configurata per " +
                (recipient === identity ? "il tuo account" : "il destinatario"),
            );
          const content = await signer.nip44.encrypt(
            recipient,
            JSON.stringify(job.rumor),
          );
          const seal = await signer.signEvent({
            kind: 13,
            pubkey: identity,
            created_at:
              Math.floor(Date.now() / 1000) -
              Math.floor(Math.random() * 172800),
            tags: [],
            content,
          });
          copies.push({
            recipient,
            urls,
            event: nip59.createWrap(seal, recipient),
            accepted: false,
          });
        }
        job.copies = copies;
      }
      if (!current(token, identity)) throw new Error("Sessione cambiata.");
      await Promise.all(
        job.copies
          .filter((c) => !c.accepted)
          .map(async (c) => {
            try {
              await Promise.any(pool.publish(c.urls, c.event));
              c.accepted = true;
            } catch {
              c.accepted = false;
            }
          }),
      );
      if (!current(token, identity)) throw new Error("Sessione cambiata.");
      const receiver = job.copies.find((c) => c.recipient === job.recipient);
      job.status = job.copies.every((c) => c.accepted)
        ? "sent"
        : receiver?.accepted
          ? "partial"
          : "failed";
      job.error =
        job.status === "failed"
          ? "Nessun relay del destinatario ha accettato il messaggio."
          : "";
      if (job.status === "failed") throw new Error(job.error);
      return job.status === "sent";
    } catch (err) {
      job.status = "failed";
      job.error = err.message;
      throw err;
    } finally {
      job.busy = false;
      if (current(token, identity)) changed();
    }
  }
  return {
    get active() {
      return !!subscription;
    },
    messages,
    failed,
    outbox,
    peerFor,
    stop() {
      generation++;
      subscription?.close();
      subscription = null;
      pager?.reset();
      pager = null;
      owner = null;
      queued.clear();
      decryptQueue = Promise.resolve();
      messages.clear();
      wrapped.clear();
      processed.clear();
      processing.clear();
      failed.clear();
      outbox.clear();
      read.clear();
    },
    async start() {
      const identity = getIdentity();
      if (!identity || !getSigner()?.nip44)
        throw new Error("Serve un signer con supporto NIP-44.");
      if (owner !== identity) this.stop();
      else {
        generation++;
        subscription?.close();
        subscription = null;
        pager?.reset();
        processing.clear();
        queued.clear();
        decryptQueue = Promise.resolve();
      }
      owner = identity;
      const token = generation,
        urls = await inbox(identity);
      if (!current(token, identity)) return;
      if (!urls.length)
        throw new Error("Configura prima i relay della tua inbox.");
      pager = createPager({
        pool,
        getRelays: () => urls,
        filter: { kinds: [1059], "#p": [identity] },
        onEvent: (e) => enqueue(e, token, identity),
        pageSize: 100,
      });
      for (const e of wrapped.values()) pager.remember(e);
      subscription = pool.subscribeMany(
        urls,
        { kinds: [1059], "#p": [identity], limit: 100 },
        { onevent: (e) => enqueue(e, token, identity) },
      );
      await this.retryFailed();
      changed();
    },
    async more() {
      if (!pager) await this.start();
      return pager?.more();
    },
    async retryFailed() {
      const token = generation,
        identity = getIdentity();
      for (const id of [...failed.keys()]) {
        if (!current(token, identity)) return;
        failed.delete(id);
        const event = wrapped.get(id);
        if (event) await enqueue(event, token, identity);
      }
    },
    markRead(peer) {
      for (const m of messages.values())
        if (peerFor(m) === peer) read.add(m.id);
      changed();
    },
    markAllRead() {
      for (const m of messages.values()) read.add(m.id);
      changed();
    },
    conversations() {
      const byPeer = new Map();
      for (const m of messages.values()) {
        const peer = peerFor(m);
        if (!byPeer.has(peer)) byPeer.set(peer, { peer, unread: 0, last: m });
        const c = byPeer.get(peer);
        if (m.created_at > c.last.created_at) c.last = m;
        if (m.pubkey !== getIdentity() && !read.has(m.id)) c.unread++;
      }
      return [...byPeer.values()].sort(
        (a, b) => b.last.created_at - a.last.created_at,
      );
    },
    async configure() {
      const identity = getIdentity();
      if (!identity) throw new Error("Connetti la tua identità.");
      const urls = getRelays().slice(0, 3);
      if (!urls.length) throw new Error("Configura almeno un relay.");
      const event = await getSigner().signEvent({
        kind: 10050,
        pubkey: identity,
        created_at: Math.floor(Date.now() / 1000),
        tags: urls.map((u) => ["relay", u]),
        content: "",
      });
      if (identity !== getIdentity()) throw new Error("Sessione cambiata.");
      await Promise.any(pool.publish(getRelays(), event));
      await this.start();
    },
    async send(recipient, text) {
      if (isBlocked(recipient))
        throw new Error("Sblocca questa persona prima di inviare messaggi.");
      const identity = getIdentity();
      if (owner !== identity) {
        this.stop();
        owner = identity;
      }
      if (!identity || !getSigner()?.nip44)
        throw new Error("Connetti un signer con supporto NIP-44.");
      if (
        !/^[a-f0-9]{64}$/.test(recipient) ||
        !text.trim() ||
        text.length > 10000
      )
        throw new Error("Destinatario o messaggio non valido.");
      const rumor = {
        kind: 14,
        pubkey: identity,
        created_at: Math.floor(Date.now() / 1000),
        tags: [["p", recipient]],
        content: text.trim(),
      };
      rumor.id = getEventHash(rumor);
      if (outbox.has(rumor.id)) return attempt(outbox.get(rumor.id));
      const job = {
        id: rumor.id,
        owner: identity,
        recipient,
        rumor,
        status: "sending",
        copies: null,
        busy: false,
      };
      outbox.set(job.id, job);
      messages.set(rumor.id, rumor);
      return attempt(job);
    },
    async retry(id) {
      const job = outbox.get(id);
      if (!job) throw new Error("Invio non disponibile.");
      return attempt(job);
    },
  };
}
