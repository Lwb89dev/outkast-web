// Protect the UI before nostr-tools parses/verifies relay messages. Preserve
// protocol ordering (including EOSE/OK); an overflow closes the connection
// instead of silently losing events or publication acknowledgements.
// Browsers accept only 1000 or 3000-4999 in WebSocket.close(): 1009 (message too big) threw, so the guard left the
// relay connected and every further frame threw again. 4009 is the application-range equivalent.
export const CLOSE_RESOURCE_LIMIT = 4009;
export function guardedWebSocket(
  Native = globalThis.WebSocket,
  {
    maxFrame = 256 * 1024,
    maxQueued = 1024,
    maxBuffered = 4 * 1024 * 1024,
    maxPerSecond = 2000,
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
      const reject = () => {
        blocked.set(address, Date.now() + cooldownMs);
        this.close(CLOSE_RESOURCE_LIMIT, "Client resource limit");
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
        if (
          typeof data !== "string" ||
          data.length > maxFrame ||
          this.queue.length >= maxQueued ||
          this.bytes + data.length * 2 > maxBuffered ||
          ++this.count > maxPerSecond
        )
          return reject();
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
