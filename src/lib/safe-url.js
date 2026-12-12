// Parse complete URLs. Never infer a trusted scheme from a substring or suffix.
export function safeWebUrl(value, { httpsOnly = false } = {}) {
  if (
    typeof value !== "string" ||
    value !== value.trim() ||
    /[\u0000-\u0020\u007f]/.test(value)
  )
    return null;
  try {
    const u = new URL(value);
    if (
      ![httpsOnly ? "https:" : "http:", "https:"].includes(u.protocol) ||
      u.username ||
      u.password
    )
      return null;
    return u.href;
  } catch {
    return null;
  }
}

// Used for app-initiated network requests. Plain hyperlinks still use the
// broader safeWebUrl policy. DNS aliases/redirect chains need server-side
// controls too; browser-only validation cannot prove an address is public.
export function publicNetworkUrl(value, protocols = ["https:"]) {
  try {
    if (
      typeof value !== "string" ||
      value.length > 4096 ||
      value !== value.trim() ||
      /[\u0000-\u0020\u007f]/.test(value)
    )
      return null;
    const url = new URL(value),
      host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (
      !protocols.includes(url.protocol) ||
      url.username ||
      url.password ||
      !host.includes(".") ||
      /^\d+(?:\.\d+){3}$/.test(host) ||
      host.includes(":") ||
      /(^|\.)(localhost|local|lan|internal|home|arpa)$/.test(host) ||
      /(^|\.)(google\.[a-z.]+|googleusercontent\.com|gstatic\.com|googleapis\.com|ggpht\.com|youtube\.com|ytimg\.com)$/.test(
        host,
      )
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}

// A relay on THIS machine, for a person who runs one locally (e.g. `ws://localhost:7777`).
// Cleartext `ws:` is accepted for loopback only: it never leaves the computer, so there is nothing to
// intercept, and it cannot be used to reach other machines on a network (no LAN ranges, no link-local or
// cloud-metadata addresses, no public hosts). The Content-Security-Policy lists the same hosts
// (`localhost` and `127.0.0.1`; CSP has no syntax for IPv6 literals or address ranges).
// This function only says whether a URL *could* be a local relay; whether it is used at all is decided
// by the person's own allow-list (see relaySelection), never by a URL found in an event.
export function isLoopbackHost(hostname) {
  const host = String(hostname).toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  return !!v4 && v4[1] === "127" && v4.slice(1).every((n) => Number(n) <= 255);
}
export function localRelayUrl(value) {
  try {
    if (
      typeof value !== "string" ||
      value.length > 2048 ||
      value !== value.trim() ||
      /[\u0000-\u0020\u007f]/.test(value)
    )
      return null;
    const url = new URL(value);
    if (
      url.protocol !== "ws:" ||
      url.username ||
      url.password ||
      url.hash ||
      url.search ||
      !isLoopbackHost(url.hostname)
    )
      return null;
    return url.href.replace(/\/$/, "");
  } catch {
    return null;
  }
}

export const isLocalRelay = (url) => /^ws:\/\//i.test(String(url));
// Heavy bulk queries (hundreds of contact lists or profiles) go to a few relays, not to every one:
// the person's own local relay first (cheap, and theirs), then the others in the order they chose.
export const BULK_RELAYS = 6;
export const bulkRelays = (list) =>
  [...list.filter(isLocalRelay), ...list.filter((u) => !isLocalRelay(u))].slice(0, BULK_RELAYS);
