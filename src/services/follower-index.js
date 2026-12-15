import { readRemoteBody } from "../lib/remote-json.js";

// The same public index used by nostrich.org, through our fixed-origin proxy.
// Only the public profile key is sent; no cookies, signer or account state.
export async function indexedFollowers(key, { fetchImpl = fetch } = {}) {
  if (!/^[a-f0-9]{64}$/.test(key)) return undefined;
  try {
    const response = await fetchImpl(`/api/profile-counts?pubkey=${key}`, {
      credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      cache: "no-store", signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) return undefined;
    const bytes = await readRemoteBody(response, 16 * 1024);
    const data = bytes === null ? await response.json() : JSON.parse(new TextDecoder().decode(bytes));
    return Number.isSafeInteger(data?.followers) && data.followers >= 0 ? data.followers : undefined;
  } catch { return undefined; }
}
