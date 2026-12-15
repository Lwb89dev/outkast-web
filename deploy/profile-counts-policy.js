// Shared by Vite and the optional Nginx njs handler. No incoming request data,
// credentials or upstream headers are ever included in an outgoing response.
const MAX_BYTES = 16 * 1024;
const TIMEOUT_MS = 6000;
const CACHE_MS = 5 * 60 * 1000;
const KEY = /^[a-f0-9]{64}$/;
const UPSTREAM = "https://nostrich.org/api/counts?pubkey=";
const HEADERS = { Accept: "application/json", "Accept-Encoding": "identity" };

function parseReply(response, text) {
  if (response.status !== 200 || response.redirected ||
      !/^application\/json(?:\s*;\s*charset\s*=\s*utf-8)?\s*$/i.test(response.headers.get("content-type") || "") ||
      ![null, "", "identity"].includes(response.headers.get("content-encoding")) ||
      Number(response.headers.get("content-length")) > MAX_BYTES ||
      Buffer.byteLength(text, "utf8") > MAX_BYTES) throw new Error("Invalid upstream response");
  const data = JSON.parse(text);
  if (!data || Array.isArray(data) || !Number.isSafeInteger(data.followers) || data.followers < 0)
    throw new Error("Invalid follower count");
  return data.followers;
}
function reply(status, followers, retryAfter) {
  return { status, body: status === 200 ? JSON.stringify({ followers }) : "{}", retryAfter };
}
function deadline(work, timeoutMs) {
  let timer;
  return Promise.race([Promise.resolve().then(work), new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Index timeout")), timeoutMs);
  })]).finally(() => clearTimeout(timer));
}
// Stores contain only sanitized numbers, timestamps and short locks. Nginx uses
// bounded shared dictionaries: locks and cached responses work across workers.
function createGateway({ cache, control, fetchCount, now = Date.now, timeoutMs = TIMEOUT_MS,
  pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), pollMs = 25,
}) {
  const read = (store, key) => { const raw = store.get(key); return raw ? JSON.parse(raw) : null; };
  const fresh = (key) => {
    const row = read(cache, key);
    return row && row.until > now() ? reply(200, row.followers) : null;
  };
  return {
    async lookup(key) {
      if (!KEY.test(key)) return reply(400);
      const hit = fresh(key);
      if (hit) return hit;
      const circuit = read(control, "circuit");
      if (circuit?.nextAt > now()) return reply(503, null, Math.ceil((circuit.nextAt - now()) / 1000));
      const lock = "key:" + key;
      let acquired;
      try { acquired = control.add(lock, "1", timeoutMs + 2000); } catch { return reply(503, null, 5); }
      if (!acquired) {
        // A waiter cannot start a second upstream request. Waiting is bounded
        // even if the worker owning the lock exits or the response is rejected.
        const end = now() + timeoutMs + 500;
        const maxPolls = Math.ceil((timeoutMs + 500) / pollMs);
        for (let i = 0; i < maxPolls && now() <= end; i++) {
          const shared = fresh(key);
          if (shared) return shared;
          if (!control.get(lock)) return reply(503, null, 5);
          await pause(pollMs);
        }
        return reply(503, null, 5);
      }
      // ngx.fetch has an idle timeout but no AbortSignal. Keep ownership while
      // its transport is still alive after our response deadline. A crashed VM
      // stops renewal and the short lease expires; late data is never cached.
      let pulse, settled = false, responded = false;
      const release = () => { clearTimeout(pulse); control.delete(lock); };
      const renew = () => {
        control.set(lock, "1", timeoutMs + 2000);
        pulse = setTimeout(renew, Math.max(10, Math.min(2000, timeoutMs / 2)));
        pulse?.unref?.(); // Node test/tooling timers must not keep a process alive.
      };
      renew();
      const transport = Promise.resolve().then(() => fetchCount(key)).finally(() => {
        settled = true;
        if (responded) release();
      });
      try {
        const followers = await deadline(() => transport, timeoutMs);
        if (!Number.isSafeInteger(followers) || followers < 0) throw new Error("Invalid count");
        cache.set(key, JSON.stringify({ followers, until: now() + CACHE_MS }), CACHE_MS);
        control.delete("circuit");
        return reply(200, followers);
      } catch {
        const previous = read(control, "circuit"), failures = Math.min((previous?.failures || 0) + 1, 7);
        const delay = Math.min(300000, 5000 * 2 ** (failures - 1));
        control.set("circuit", JSON.stringify({ failures, nextAt: now() + delay }), delay + 600000);
        return reply(502, null, Math.ceil(delay / 1000));
      } finally { responded = true; if (settled) release(); }
    },
  };
}
function createMemoryStore(limit, { now = Date.now, evict = true } = {}) {
  const rows = new Map();
  const get = (key) => {
    const row = rows.get(key);
    if (row && row.until > now()) return row.value;
    rows.delete(key);
  };
  const set = (key, value, ttl) => {
    if (!rows.has(key) && rows.size >= limit) {
      for (const k of rows.keys()) get(k);
      if (rows.size >= limit) {
        if (!evict) throw new Error("Store full");
        rows.delete(rows.keys().next().value);
      }
    }
    rows.set(key, { value, until: now() + ttl });
  };
  return { get, set, delete: (key) => rows.delete(key),
    add(key, value, ttl) { if (get(key) !== undefined) return false; set(key, value, ttl); return true; },
    size: () => rows.size,
  };
}
// Dedicated API buckets; only trusted socket addresses are used by Vite.
// A global bucket still bounds traffic if many clients rotate their addresses.
function createLimiter({ now = Date.now } = {}) {
  const clients = createMemoryStore(1024, { now });
  let global = { tokens: 30, at: now() };
  const spend = (row, rate, capacity) => {
    row.tokens = Math.min(capacity, row.tokens + Math.max(0, now() - row.at) * rate / 1000);
    row.at = now();
    if (row.tokens < 1) return false;
    row.tokens--;
    return true;
  };
  return (ip) => {
    if (!spend(global, 10, 30)) return false;
    const row = clients.get(ip) || { tokens: 10, at: now() };
    const ok = spend(row, 2, 10);
    clients.set(ip, row, 60000);
    return ok;
  };
}
export default { MAX_BYTES, TIMEOUT_MS, CACHE_MS, UPSTREAM, HEADERS, KEY,
  parseReply, createGateway, createMemoryStore, createLimiter };
