// Scheduled notes: held on this device and published, signed at that moment, when their time comes.
//
// Nostr has no server-side scheduling and a signed event cannot be dated in the future (relays refuse a
// created_at that far ahead), so the note stays unsigned in this browser until it is due. That means OUTKAST has
// to be open at that moment. A note that came due while the app was closed (or the computer asleep) is not sent
// blindly hours later: it is listed as missed and waits for a person to publish or drop it.
export const SCHEDULE_PREFIX = "outkast-scheduled:";
export const MIN_LEAD_MS = 60 * 1000;
export const MAX_LEAD_MS = 365 * 24 * 3600 * 1000;
export const MAX_QUEUED = 50;
/** A note this late (timer jitter, a throttled background tab) still goes out by itself. */
export const GRACE_MS = 2 * 60 * 1000;

const hex = /^[a-f0-9]{64}$/;
const clean = (item) => {
  if (!item || typeof item !== "object") return null;
  const { id, due, template } = item;
  if (typeof id !== "string" || !/^[\w-]{8,40}$/.test(id)) return null;
  if (!Number.isSafeInteger(due) || due <= 0) return null;
  if (!template || ![1, 1068].includes(template.kind) || typeof template.content !== "string") return null;
  if (!Array.isArray(template.tags) || template.tags.length > 200) return null;
  if (!template.tags.every((t) => Array.isArray(t) && t.every((v) => typeof v === "string"))) return null;
  return { id, due, template: { kind: template.kind, tags: template.tags, content: template.content } };
};

export function createScheduledNotes({ storage = globalThis.localStorage, now = () => Date.now(), random = () => crypto.randomUUID() } = {}) {
  const key = (owner) => SCHEDULE_PREFIX + (hex.test(owner || "") ? owner : "guest");
  const read = (owner) => {
    try {
      const list = JSON.parse(storage.getItem(key(owner)));
      return (Array.isArray(list) ? list : []).map(clean).filter(Boolean).slice(0, MAX_QUEUED);
    } catch {
      return [];
    }
  };
  const write = (owner, list) => {
    try {
      if (list.length) storage.setItem(key(owner), JSON.stringify(list));
      else storage.removeItem(key(owner));
    } catch {
      throw new Error("Spazio locale non disponibile: la nota non può essere programmata.");
    }
  };
  return {
    list: (owner) => read(owner).sort((a, b) => a.due - b.due),
    add(owner, { due, event }) {
      if (!hex.test(owner || "")) throw new Error("Connetti la tua identità per programmare una nota.");
      const lead = due - now();
      if (!Number.isSafeInteger(due) || lead < MIN_LEAD_MS) throw new Error("Scegli un orario almeno un minuto nel futuro.");
      if (lead > MAX_LEAD_MS) throw new Error("Puoi programmare una nota fino a un anno avanti.");
      const list = read(owner);
      if (list.length >= MAX_QUEUED) throw new Error("Hai troppe note programmate: pubblicane o annullane qualcuna.");
      const item = clean({ id: random().replace(/[^\w-]/g, "").slice(0, 36), due, template: event });
      if (!item) throw new Error("Nota non valida.");
      write(owner, [...list, item]);
      return item;
    },
    remove(owner, id) {
      write(owner, read(owner).filter((item) => item.id !== id));
    },
    take(owner, id) {
      const list = read(owner);
      const item = list.find((entry) => entry.id === id);
      if (item) write(owner, list.filter((entry) => entry.id !== id));
      return item || null;
    },
    /** Puts a note back after a failed send, so a signer or relay hiccup never loses it. */
    restore(owner, item) {
      const list = read(owner);
      if (!list.some((entry) => entry.id === item.id)) write(owner, [...list, item].slice(0, MAX_QUEUED));
    },
    /** Notes whose time has come, split into the ones to send now and the ones that were missed. */
    due(owner) {
      const t = now();
      const ready = [];
      const missed = [];
      for (const item of read(owner)) {
        if (item.due > t) continue;
        (t - item.due <= GRACE_MS ? ready : missed).push(item);
      }
      return { ready, missed };
    },
    /** Milliseconds until the next note is due (Infinity if none). */
    nextIn(owner) {
      const next = read(owner).reduce((min, item) => Math.min(min, item.due), Infinity);
      return next - now();
    },
  };
}

/** The unsigned event a queued item becomes at the moment it is sent. */
export function dueEvent(item, owner, at = Date.now()) {
  return { kind: item.template.kind, pubkey: owner, created_at: Math.floor(at / 1000), tags: item.template.tags, content: item.template.content };
}

/** A poll whose closing time has already passed when its note goes out must not be published as a dead poll. */
export function pollEnded(item, at = Date.now()) {
  if (item.template.kind !== 1068) return false;
  const ends = Number(item.template.tags.find((t) => t[0] === "endsAt")?.[1]);
  return Number.isFinite(ends) && ends <= Math.floor(at / 1000);
}
