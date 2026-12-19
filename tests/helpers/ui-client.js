// A real OUTKAST client running in jsdom against simulated relays, for integration tests.
//
// Two rules keep these tests honest on any machine:
//   1. Never wait a fixed time and then look. The client does real work (signature checks, rendering) whose
//      duration depends on the CPU, so a test waits for the observable state it needs (`waitFor`) with a
//      generous deadline. A slow machine makes it slower, never wrong.
//   2. Always tear the client down. `withClient` closes every relay socket, drops every pending relay delivery
//      and closes the window (which stops the app's timers) in a `finally`, so a failed assertion cannot leave
//      the process alive.
import { build } from "vite";
import { webcrypto } from "node:crypto";
import { JSDOM } from "jsdom";
import { generateSecretKey, getPublicKey, finalizeEvent, nip44, matchFilter } from "nostr-tools";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Resolve with the first truthy value `check` returns; reject, naming `what`, when `timeout` ms pass first.
 * `check` may throw (the state is not there yet); the last error is reported if the deadline is reached.
 */
export async function waitFor(check, { timeout = 15000, interval = 5, what = "the expected state" } = {}) {
  const deadline = performance.now() + timeout;
  let last = null;
  for (;;) {
    try {
      const value = await check();
      if (value) return value;
      last = null;
    } catch (error) {
      last = error;
    }
    if (performance.now() >= deadline)
      throw new Error(`Timed out after ${timeout} ms waiting for ${what}` + (last ? ` (last error: ${last.message})` : ""));
    await wait(interval);
  }
}

// The app is bundled once per test file: it is the slow part and does not change between tests.
let bundle = null;
const appBundle = () =>
  (bundle ||= build({
    configFile: false,
    logLevel: "silent",
    build: { write: false, rollupOptions: { output: { format: "iife", inlineDynamicImports: true } } },
  }).then(({ output }) => output.find((chunk) => chunk.isEntry).code));

/** The signed events the simulated relays hold. */
export function createFixture() {
  const key = generateSecretKey(),
    pubkey = getPublicKey(key),
    otherKey = generateSecretKey();
  const sign = (event, signer = key) => finalizeEvent(event, signer);
  const note = sign({ kind: 1, created_at: Math.floor(Date.now() / 1000), tags: [], content: "hello test https://example.org/a.png" });
  const privateBookmark = "af".repeat(32);
  const listEvent = sign({
    kind: 10003,
    created_at: Math.floor(Date.now() / 1000),
    tags: [["e", note.id]],
    content: nip44.encrypt(JSON.stringify([["e", privateBookmark]]), nip44.getConversationKey(key, pubkey)),
  });
  const profile = sign({ kind: 0, created_at: 100, tags: [], content: JSON.stringify({ name: "Tester", nip05: "tester@example.org" }) });
  const notification = sign({ kind: 7, created_at: 110, tags: [["p", pubkey], ["e", note.id]], content: "+" }, otherKey);
  const article = sign({ kind: 30023, created_at: 100, tags: [["d", "test-article"], ["title", "Test article"]], content: "test article body" });
  return {
    key, pubkey, note, privateBookmark, listEvent, profile, notification, article,
    events: new Map([note, listEvent, profile, notification, article].map((e) => [e.id, e])),
  };
}

/**
 * Start the client. `latency` delays every relay reply by that many real milliseconds (0 = as soon as possible).
 * Returns the page, the simulated relays' state and `close()`; prefer `withClient`, which always calls it.
 */
export async function startClient({ latency = 0 } = {}) {
  const fixture = createFixture();
  const { key, pubkey } = fixture;
  const published = [],
    errors = [],
    sockets = new Set(),
    relayTimers = new Set();
  let closed = false,
    timersAtClose = 0;
  const dom = new JSDOM('<div id="app"></div>', { url: "http://localhost", runScripts: "outside-only" });
  const w = dom.window;
  // Count the timers the app has alive, so a test can prove that tear-down really stopped them.
  const appTimers = new Set();
  const rawTimeout = w.setTimeout.bind(w),
    rawInterval = w.setInterval.bind(w),
    rawClear = w.clearTimeout.bind(w); // jsdom uses one id space for timeouts and intervals
  w.setTimeout = (fn, delay, ...args) => {
    const id = rawTimeout((...a) => (appTimers.delete(id), fn(...a)), delay, ...args);
    appTimers.add(id);
    return id;
  };
  w.setInterval = (fn, delay, ...args) => {
    const id = rawInterval(fn, delay, ...args);
    appTimers.add(id);
    return id;
  };
  const stopTimer = (id) => (appTimers.delete(id), rawClear(id));
  Object.defineProperty(w, "crypto", { value: webcrypto });
  Object.assign(w, {
    clearTimeout: (id) => stopTimer(id),
    clearInterval: (id) => stopTimer(id),
    requestAnimationFrame: (fn) => w.setTimeout(() => fn(w.performance.now()), 0),
    cancelAnimationFrame: (id) => stopTimer(id),
    TextEncoder,
    TextDecoder,
    fetch: () => Promise.resolve({ ok: true, json: async () => ({ names: { tester: pubkey } }) }),
    console,
  });
  // A relay reply: immediately (a microtask) or after the simulated network delay. Nothing is delivered
  // after close(), and no reply can outlive the client.
  const reply = (fn) => {
    if (!latency) return queueMicrotask(() => !closed && fn());
    const timer = setTimeout(() => {
      relayTimers.delete(timer);
      if (!closed) fn();
    }, latency);
    relayTimers.add(timer);
  };
  class Socket {
    static OPEN = 1;
    static CONNECTING = 0;
    static CLOSED = 3;
    constructor() {
      this.readyState = 0;
      sockets.add(this);
      reply(() => {
        this.readyState = 1;
        this.onopen?.();
      });
    }
    send(raw) {
      // NIP-01: a REQ may carry several filters; an event matching any of them is sent once.
      const [type, id, ...filters] = JSON.parse(raw);
      if (type === "REQ")
        reply(() => {
          for (const event of fixture.events.values())
            if (filters.some((filter) => matchFilter(filter, event))) this.onmessage?.({ data: JSON.stringify(["EVENT", id, event]) });
          this.onmessage?.({ data: JSON.stringify(["EOSE", id]) });
        });
      if (type === "EVENT") {
        published.push(id);
        fixture.events.set(id.id, id);
        reply(() => this.onmessage?.({ data: JSON.stringify(["OK", id.id, true, ""]) }));
      }
    }
    // The app closing a connection: it is told, with a real CloseEvent shape (it reads code and reason).
    close(code = 1000, reason = "") {
      if (this.readyState === 3) return;
      this.readyState = 3;
      const onclose = this.onclose;
      this.onmessage = this.onopen = this.onclose = null;
      onclose?.({ code, reason, wasClean: true });
    }
    // Test tear-down: the client is going away, so nothing is delivered to it any more.
    detach() {
      this.readyState = 3;
      this.onmessage = this.onopen = this.onclose = this.onerror = null;
    }
  }
  w.WebSocket = Socket;
  w.nostr = {
    getPublicKey: async () => pubkey,
    nip44: {
      encrypt: async (p, s) => nip44.encrypt(s, nip44.getConversationKey(key, p)),
      decrypt: async (p, s) => nip44.decrypt(s, nip44.getConversationKey(key, p)),
    },
    signEvent: async (e) => w.JSON.parse(JSON.stringify(finalizeEvent(JSON.parse(JSON.stringify(e)), key))),
  };
  w.addEventListener("error", (e) => errors.push(e.error));

  const close = () => {
    if (closed) return;
    closed = true;
    timersAtClose = appTimers.size;
    // Each step is independent and the window is closed last whatever happened before it: one failing
    // step must never leave the app's timers running.
    const steps = [
      () => (relayTimers.forEach((timer) => clearTimeout(timer)), relayTimers.clear()),
      () => sockets.forEach((socket) => socket.detach()),
      () => [...appTimers].forEach(stopTimer),
      () => w.close(),
    ];
    const failures = [];
    for (const step of steps)
      try {
        step();
      } catch (error) {
        failures.push(error);
      }
    if (failures.length) throw new AggregateError(failures, "tear-down of the test client failed");
  };
  const $ = (selector) => w.document.querySelector(selector);
  const client = {
    ...fixture,
    w,
    errors,
    published,
    sockets,
    $,
    close,
    isClosed: () => closed,
    pendingRelayTimers: () => relayTimers.size,
    pendingAppTimers: () => appTimers.size,
    appTimersAtClose: () => timersAtClose,
    waitFor,
    // Wait until the element exists, then click it.
    async press(selector) {
      const element = await waitFor(() => $(selector), { what: `${selector} to appear` });
      element.click();
    },
  };
  try {
    // jsdom evaluates classic scripts: the app is built as one inline bundle here. The real split chunks and
    // their loading are covered by the Playwright tests.
    w.eval(await appBundle());
  } catch (error) {
    close();
    throw error;
  }
  return client;
}

/** Run `scenario` against a started client and always tear it down, pass or fail. */
export async function withClient(options, scenario) {
  const client = await startClient(options);
  try {
    return await scenario(client);
  } finally {
    client.close();
  }
}
