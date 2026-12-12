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
