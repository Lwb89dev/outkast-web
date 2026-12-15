import { readRemoteBody } from "../src/lib/remote-json.js";
import policy from "../deploy/profile-counts-policy.js";

// A single read-only upstream, never an arbitrary URL or a general API proxy.
export function createProfileCountsProxy({ fetchImpl = fetch, now = Date.now, timeoutMs = policy.TIMEOUT_MS } = {}) {
  const allowed = policy.createLimiter({ now });
  let active = 0;
  const gateway = policy.createGateway({ now, timeoutMs,
    cache: policy.createMemoryStore(400, { now }),
    control: policy.createMemoryStore(17, { now, evict: false }),
    fetchCount: async (key) => {
      const response = await fetchImpl(policy.UPSTREAM + key, {
        method: "GET", headers: policy.HEADERS, credentials: "omit", redirect: "error",
        referrerPolicy: "no-referrer", signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status !== 200 || response.redirected ||
          !/^application\/json(?:\s*;\s*charset\s*=\s*utf-8)?\s*$/i.test(response.headers.get("content-type") || "")) {
        await response.body?.cancel();
        throw new Error("Invalid upstream response");
      }
      const bytes = await readRemoteBody(response, policy.MAX_BYTES);
      if (bytes === null) throw new Error("Missing upstream body");
      return policy.parseReply(response, new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    },
  });
  return async (request, response, next) => {
    if (request.url?.split("?")[0] !== "/api/profile-counts") return next();
    response.setHeader("Content-Type", "application/json");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    const fail = (status) => { response.statusCode = status; response.end("{}"); };
    if (request.method !== "GET") return fail(405);
    const match = /^\/api\/profile-counts\?pubkey=([a-f0-9]{64})$/.exec(request.url);
    if (!match) return fail(400);
    if (!allowed(request.socket?.remoteAddress || "local")) {
      response.setHeader("Retry-After", "1");
      return fail(429);
    }
    if (active >= 16) { response.setHeader("Retry-After", "1"); return fail(503); }
    active++;
    try {
      const result = await gateway.lookup(match[1]);
      if (result.retryAfter) response.setHeader("Retry-After", String(result.retryAfter));
      response.statusCode = result.status;
      response.end(result.body);
    } catch { fail(503); }
    finally { active--; }
  };
}
