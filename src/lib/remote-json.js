import { publicNetworkUrl } from "./safe-url.js";
export async function remoteJson(
  url,
  {
    fetchImpl = fetch,
    signal,
    timeout = 10000,
    maxBytes = 256 * 1024,
    ...options
  } = {},
) {
  const safe = publicNetworkUrl(String(url));
  if (!safe) throw new Error("Endpoint remoto HTTPS non consentito.");
  const deadline = AbortSignal.timeout(timeout);
  const response = await fetchImpl(safe, {
    ...options,
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error("Servizio remoto non disponibile.");
  const bytes = await readRemoteBody(response, maxBytes);
  if (bytes === null) return response.json();
  return JSON.parse(new TextDecoder().decode(bytes));
}
export async function readRemoteBody(response, maxBytes) {
  if (Number(response.headers?.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw new Error("Risposta remota troppo grande.");
  }
  if (!response.body?.getReader) {
    // Minimal injected fetch fixtures have no stream; browser Responses do.
    if (!response.text) return null;
    const text = await response.text();
    if (text.length > maxBytes)
      throw new Error("Risposta remota troppo grande.");
    return new TextEncoder().encode(text);
  }
  const reader = response.body.getReader(),
    chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) throw new Error("Risposta remota troppo grande.");
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}
