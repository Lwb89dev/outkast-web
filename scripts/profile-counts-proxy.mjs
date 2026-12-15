import { remoteJson } from "../src/lib/remote-json.js";

// A single read-only upstream, never an arbitrary URL or a general API proxy.
export function createProfileCountsProxy({ fetchImpl = fetch } = {}) {
  return async (request, response, next) => {
    if (request.url?.split("?")[0] !== "/api/profile-counts") return next();
    response.setHeader("Content-Type", "application/json");
    response.setHeader("Cache-Control", "no-store");
    const fail = (status) => { response.statusCode = status; response.end("{}"); };
    if (request.method !== "GET") return fail(405);
    const match = /^\/api\/profile-counts\?pubkey=([a-f0-9]{64})$/.exec(request.url);
    if (!match) return fail(400);
    try {
      const data = await remoteJson(`https://nostrich.org/api/counts?pubkey=${match[1]}`, {
        fetchImpl, timeout: 6000, maxBytes: 16 * 1024,
      });
      if (!Number.isSafeInteger(data?.followers) || data.followers < 0) return fail(502);
      response.end(JSON.stringify({ followers: data.followers }));
    } catch { fail(502); }
  };
}
