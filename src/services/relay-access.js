import { secureRelay } from "./relay-directory.js";
export function createRelayAccess({
  pool,
  getIdentity,
  getSigner,
  getSession,
  storage = localStorage,
  onChange = () => {},
}) {
  const pending = new Set();
  const key = () => `outkast-auth-approved:${getIdentity() || "guest"}`;
  const read = () => {
    try {
      return new Set(
        JSON.parse(storage.getItem(key()) || "[]")
          .map(secureRelay)
          .filter(Boolean),
      );
    } catch {
      return new Set();
    }
  };
  const save = (set) => storage.setItem(key(), JSON.stringify([...set]));
  const signFor = () => {
    const identity = getIdentity(),
      session = getSession();
    return async (template) => {
      if (!identity || identity !== getIdentity() || session !== getSession())
        throw new Error("Sessione cambiata.");
      return getSigner().signEvent({ ...template, pubkey: identity });
    };
  };
  return {
    pending,
    approved: () => [...read()],
    allowed: (url) => read().has(secureRelay(url)),
    handler(url) {
      if (!getIdentity()) return null;
      const normalized = secureRelay(url);
      if (!normalized) return null;
      if (read().has(normalized)) return signFor();
      pending.add(normalized);
      onChange();
      return null;
    },
    configure(urls, enabled) {
      if (!getIdentity()) throw new Error("Connetti la tua identità.");
      const set = read();
      for (const url of urls) {
        const normalized = secureRelay(url);
        if (normalized) {
          enabled ? set.add(normalized) : set.delete(normalized);
        }
      }
      save(set);
      onChange();
    },
    async approve(url) {
      if (!getIdentity()) throw new Error("Connetti la tua identità.");
      const normalized = secureRelay(url);
      if (!normalized) throw new Error("Relay non valido.");
      this.configure([normalized], true);
      const relay = await pool.ensureRelay(normalized);
      try {
        await relay.auth(signFor());
      } catch (err) {
        this.configure([normalized], false);
        throw err;
      }
      pending.delete(normalized);
      onChange();
    },
    reset() {
      pending.clear();
      onChange();
    },
  };
}
