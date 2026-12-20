// Protect the UI before nostr-tools parses/verifies relay messages. Preserve
// protocol ordering (including EOSE/OK); a flood (queue, memory or rate) closes the
// connection instead of silently losing events or publication acknowledgements.
// A single oversized frame is only dropped: it is one event we refuse to parse (EOSE,
// OK and CLOSED are tiny), and closing for it took every other subscription on that
// relay down with it, e.g. a large contact list ended the notification stream.
// Browsers accept only 1000 or 3000-4999 in WebSocket.close(): 1009 (message too big) threw, so the guard left the
// relay connected and every further frame threw again. 4009 is the application-range equivalent.
export const CLOSE_RESOURCE_LIMIT = 4009;
// Relays that told us to slow down ("rate-limited", "too many concurrent REQs", "too many subscriptions"). Bulk
// downloads such as contact lists skip them for a while, so a relay's per-IP budget stays for what the reader
// is looking at: damus, for one, allows 1 MB a minute per IP and closed the notification stream once contact
// lists had spent it.
const BUSY_MS = 10 * 60 * 1000;
const busy = new Map();
const relayKey = (url) => String(url).replace(/\/+$/, "");
export const relayBusy = (url, now = Date.now()) => (busy.get(relayKey(url)) || 0) > now;
export function markRelayBusy(url, now = Date.now()) {
  if (busy.size > 64) busy.delete(busy.keys().next().value);
  busy.set(relayKey(url), now + BUSY_MS);
}
const SLOW_DOWN = /rate.?limit|too many (concurrent|subscriptions|req)/i;
export function guardedWebSocket(
  Native = globalThis.WebSocket,
  {
    maxFrame = 256 * 1024,
    // Sized for a full history download: the notification stream alone asks a relay
    // for about a thousand events at once, on top of the feed and profiles, and a
    // repost carries the whole reposted note (one measured at 121k characters). A
    // real account's burst reached 16 MB of queued text before being parsed.
    maxQueued = 10000,
    maxBuffered = 64 * 1024 * 1024,
    maxPerSecond = 5000,
    sliceMs = 6,
    cooldownMs = 30000,
  } = {},
) {
  const blocked = new Map();
  return class GuardedSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    constructor(url, protocols) {
      const address = String(url);
      if ((blocked.get(address) || 0) > Date.now())
        throw new Error("Relay temporaneamente sospeso per eccesso di dati.");
      if (blocked.size > 64) blocked.delete(blocked.keys().next().value);
      this.socket =
        protocols === undefined ? new Native(url) : new Native(url, protocols);
      this.queue = [];
      this.bytes = 0;
      this.count = 0;
      this.window = Date.now();
      const reject = (limit) => {
        blocked.set(address, Date.now() + cooldownMs);
        this.close(CLOSE_RESOURCE_LIMIT, "Client resource limit: " + limit);
      };
      this.socket.onopen = (e) => this.onopen?.(e);
      this.socket.onerror = (e) => this.onerror?.(e);
      this.socket.onclose = (e) => {
        this.clear();
        this.onclose?.(e);
      };
      this.socket.onmessage = (e) => {
        if (this.readyState !== 1) return;
        const data = e.data;
        if (Date.now() - this.window >= 1000) {
          this.window = Date.now();
          this.count = 0;
        }
        // UTF-16 storage is bounded conservatively, without allocating a second
        // encoded copy of every untrusted frame.
        // Relay status lines are short and rare; events are checked by their first bytes only.
        if (typeof data === "string" && data.length < 1024 && (data.startsWith('["CLOSED"') || data.startsWith('["NOTICE"')) && SLOW_DOWN.test(data))
          markRelayBusy(address);
        if (typeof data !== "string" || data.length > maxFrame) {
          this.dropped = (this.dropped || 0) + 1;
          return;
        }
        const exceeded =
          this.queue.length >= maxQueued ? "queue" :
          this.bytes + data.length * 2 > maxBuffered ? "buffer" :
          ++this.count > maxPerSecond ? "rate" : "";
        if (exceeded) return reject(exceeded);
        this.queue.push(data);
        this.bytes += data.length * 2;
        if (!this.timer) this.timer = setTimeout(() => this.drain(), 0);
      };
    }
    get readyState() {
      return this.socket.readyState;
    }
    get url() {
      return this.socket.url;
    }
    get bufferedAmount() {
      return this.socket.bufferedAmount;
    }
    send(data) {
      return this.socket.send(data);
    }
    drain() {
      this.timer = null;
      const start = performance.now();
      try {
        while (this.queue.length && this.readyState === 1) {
          const data = this.queue.shift();
          this.bytes -= data.length * 2;
          try {
            this.onmessage?.({ data });
          } catch {}
          if (performance.now() - start >= sliceMs) break;
        }
      } finally {
        if (this.queue.length && this.readyState === 1)
          this.timer = setTimeout(() => this.drain(), 0);
      }
    }
    clear() {
      clearTimeout(this.timer);
      this.timer = null;
      this.queue.length = 0;
      this.bytes = 0;
    }
    close(code, reason) {
      this.clear();
      try {
        return this.socket.close(code, reason);
      } catch {
        // An invalid code or reason must never leave the socket open: close it with the plain code instead.
        return this.socket.close();
      }
    }
  };
}
