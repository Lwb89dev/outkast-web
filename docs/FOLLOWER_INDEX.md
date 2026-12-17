# Optional public follower index

OUTKAST works with the selected Nostr relays alone, and **Settings → Privacy → Conteggio follower tramite Nostrich** controls the external source for follower numbers. The setting defaults to true so profiles prefer Nostrich’s index by default, is local to this browser and identity, survives reloads, and returns to true when preferences are reset. No remote setting or account event is published.

When disabled, no index request is started. Disabling it immediately invalidates indexed figures, and responses already in flight cannot overwrite the relay count. An already transmitted request cannot be recalled. Missing endpoints, invalid data, outages and rate limiting automatically fall back to NIP-45 COUNT and bounded, verified kind-3 contact-list queries. Following lists, timeline, DMs and all other features are independent of this service. Relay figures may be incomplete and need not equal the index.

## Data and trust

The sole upstream is `https://nostrich.org/api/counts?pubkey=<64 lowercase hex characters>`. The only user-derived value sent is the public key of the profile being viewed. Nostrich can learn which public profiles the OUTKAST server queries and when. It sees the server’s IP, without directly receiving the visitor’s IP. OUTKAST’s hosting provider can see the visitor’s request; this proxy is not an anonymity service.

Both adapters construct a new GET with only constant Accept and Accept-Encoding headers; the HTTP stack supplies its own Host/TLS details. They never copy incoming headers, IP/Forwarded/X-Forwarded-For, authentication, cookies, referrer, request bodies, signer state, DMs or private keys. Vite’s limiter uses the socket address locally and ignores forwarded headers. Nginx must derive visitor addresses only from explicitly trusted ingress proxies if deployed behind one; otherwise visitors share the ingress address’s budget. No new access log, telemetry or persistent server data store is introduced. Existing operator or ingress logging remains the operator’s responsibility.

`deploy/profile-counts-policy.js` is shared by the development and production adapters. It accepts only status 200, UTF-8 application/json, identity encoding and at most **16,384 response bytes**, including chunked responses. JSON must be an object with a nonnegative safe-integer `followers` value. Extra fields are discarded; the response is freshly serialized as `{"followers":number}`. Failed responses are local `{}` objects, never upstream bodies. No upstream headers are copied: cookies, redirects, Refresh, X-Accel-Redirect, Content-Type, CSP, CORS and cache headers cannot become OUTKAST response headers. Responses use application/json, nosniff and no-store. Node fetch rejects redirects; njs fetch does not follow them and the policy rejects every non-200 status. TLS verification remains enabled.

Successful proxy results cache for five minutes: development has at most 400 entries; production uses a bounded **1 MiB** shared-memory dictionary. Requests for the same key share one fetch (production uses atomic locks across workers). Locks are bounded, use an eight-second lease renewed while the transport remains alive, and are never evicted to make room for more requests. A crashed worker stops renewal, allowing recovery after the lease expires. njs fetch lacks an AbortSignal: after the six-second response deadline its transport may still finish or hit the native idle timeout. Its key remains locked until then, pending native requests remain subject to the dedicated Nginx connection budget, and late results are discarded. The application adds its existing 400-profile, one-hour cache, scoped to relay selection and consent. The proxy’s global outage circuit uses exponential retry delays of **5, 10, 20, 40, 80, 160, 300 seconds**, capped at five minutes. A success resets the circuit; cooldown entries expire after recovery inactivity. Failures never become a zero count. Fresh cached numbers can still be served during a cooldown. No automatic retry loop is started.

API budgets are separate from static assets: 2 requests/second per address (10 initial requests), 10 requests/second globally (30 initial requests), at most 16 active API requests globally, and in Nginx at most four per address. The development limiter keeps at most 1,024 address buckets. API exhaustion cannot spend the static request/connection budget. Invalid query strings and methods are rejected before contacting the index. The response deadline is six seconds; Nginx additionally limits fetch idle intervals and DNS resolution to two seconds, with a native 16 KiB fetch buffer ceiling. Limits are initial operating values, not volumetric DDoS protection; size them for actual traffic and shared NATs.

## Production and rollback

The default `deploy/nginx.conf` requires no added module, continues to serve the same static allow-list, and returns JSON 503 for the index. Existing replacement of `__DIST__` and `__PORT__` still works. Old static deployments, static-only hosts and offline shells fall back to relays when the route is absent. The client never connects directly to Nostrich. Do not re-enable the previous raw proxy location as a workaround for missing njs.

To enable the validated endpoint, the operator needs an existing compatible Nginx HTTP njs module **0.9.1 or later with QuickJS support**, a trusted PEM CA bundle and a numeric DNS resolver appropriate for that server. The generated configuration explicitly selects `js_engine qjs`; the legacy njs engine does not support all syntax used by the shared policy. An unsupported module must fail `nginx -t` before any switch of the active configuration. No module is installed by these scripts. Keep `deploy/profile-counts.js` and `deploy/profile-counts-policy.js` together in a versioned release directory outside the web root; the generated config references that release’s handler by absolute path.

Prepare a candidate alongside the active configuration; these example commands do not reload Nginx:

```sh
node scripts/render-static-config.mjs \
  --dist /srv/outkast/releases/RELEASE/dist --port 4188 \
  --njs-module /path/to/ngx_http_js_module.so \
  --ca-bundle /path/to/trusted-ca-bundle.pem \
  --resolver 127.0.0.1 > nginx.candidate.conf
nginx -t -p /path/to/nginx-prefix/ -c /absolute/path/nginx.candidate.conf
```

Use the existing TLS terminator, trusted-ingress configuration and release procedure. The generator does not alter CSP, static headers, caching, allow-lists or host configuration. Preserve any deployment-specific settings when reviewing the candidate. Validate before the operator’s normal atomic switch/reload, and retain the prior known-good static configuration and release files. Generated njs configurations use shared dictionaries and API-only Nginx rate/connection zones; Node is used only for the existing build/configuration tooling.

To disable the service globally or roll back the integration, render the same static configuration without `--njs-module`, `--ca-bundle` and `--resolver`, validate it, and switch through the same deployment process. No database or cache migration is necessary. A browser that previously opted in receives 503 and uses relays; no client release needs to be rolled back. Retain the hardened route or the static-only route if reverting unrelated application changes: the older raw proxy lacks these upstream checks.

## Verification

`npm test` checks both adapters with synthetic upstream responses and the same malicious-payload cases: HTML/JavaScript, wrong MIME, malformed JSON, invalid UTF-8 and numeric fields, declared/chunked/UTF-8 oversize bodies, redirects, encodings, dangerous headers, failures and timeouts. It covers shared-key deduplication, TTLs, bounded storage, lock capacity, backoff/recovery, API isolation, opt-in and in-flight consent changes. Brave tests verify the actual Privacy control, reloads, relay fallback and navigation during an outage. No real events are published and no public index is load-tested.

The existing optional `scripts/check-static-server.mjs` verifies a real local Nginx’s static delivery, CSP and budgets. The development machine has no Nginx/njs binary, so production runtime validation must also be performed on the target installation before enabling the optional module. The adapter tests execute its JavaScript under Node with mocked Nginx objects; they are not a substitute for `nginx -t` and a target smoke test.

Implementation references: [Nginx njs fetch and shared dictionaries](https://nginx.org/en/docs/njs/reference.html), [HTTP njs buffer, timeout and TLS settings](https://nginx.org/en/docs/http/ngx_http_js_module.html), [JavaScript engine compatibility](https://nginx.org/en/docs/njs/compatibility.html).
