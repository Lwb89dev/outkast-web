import policy from "./profile-counts-policy.js";

// Testable adapter: production passes only bounded Nginx shared dictionaries
// and ngx.fetch, never the incoming request's headers, address or body.
function createHandler({ fetchImpl, cache, control, now, timeoutMs }) {
  const gateway = policy.createGateway({ cache, control, now, timeoutMs,
    fetchCount: async (key) => {
      const response = await fetchImpl(policy.UPSTREAM + key, {
        method: "GET", headers: policy.HEADERS, verify: true,
        max_response_body_size: policy.MAX_BYTES,
      });
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength > policy.MAX_BYTES) throw new Error("Oversized response");
      return policy.parseReply(response, new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    },
  });
  return async (r) => {
    r.headersOut["Content-Type"] = "application/json";
    r.headersOut["Cache-Control"] = "no-store";
    r.headersOut["X-Content-Type-Options"] = "nosniff";
    if (r.method !== "GET") return r.return(405, "{}");
    const match = /^pubkey=([a-f0-9]{64})$/.exec(r.variables.args || "");
    if (!match) return r.return(400, "{}");
    try {
      const result = await gateway.lookup(match[1]);
      if (result.retryAfter) r.headersOut["Retry-After"] = String(result.retryAfter);
      r.return(result.status, result.body);
    } catch { r.return(503, "{}"); }
  };
}
async function handle(r) {
  return createHandler({ fetchImpl: (url, options) => ngx.fetch(url, options),
    cache: ngx.shared.follower_cache, control: ngx.shared.follower_control,
  })(r);
}
export default { handle, createHandler };
