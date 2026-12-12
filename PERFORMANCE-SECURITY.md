# Performance and security — 11 December 2026

Local changes and tests. No deployment, no publishing to real relays and no payment. Updated on 12 December 2026 after the Underground Glass redesign was merged (see the last section).

## Repeatable measurement

`e2e/performance.spec.js` delivers 160 signed notes from four authors to the same simulated relays, in Chromium with the CPU slowed four times. The feed mounts the first 40 cards. The suite uses a single worker so that other browser tests do not compete for the CPU during the measurement.

| Measure | Before | After |
| --- | ---: | ---: |
| Sum of blocks over 50 ms | 12,043 ms | 70 ms |
| Longest single task | 12,068 ms | 68 ms |
| Maximum interval between frames | 12,133 ms | 250 ms |
| childList mutations in the feed | 6,335 | 344 |
| Observed duration, including a final 1,200 ms wait | 13,802 ms | 2,341 ms |

Blocking time falls by about 99.4% in this synthetic load. The sum counts only the part of each task that exceeds 50 ms. It is not a field measurement of Core Web Vitals nor a guarantee for every device or relay. Long frames remain during the initial mount: constant 60 fps rendering is not claimed. The JSON files are written under `artifacts/performance-*.json`, a folder excluded from version control.

## Causes fixed

- Rendering batched per frame, instead of a rebuild for every event and store callback.
- Cards identified by ID and revision: only the ones that changed are analysed and mounted. Menus, media and the composer keep their own DOM.
- Interactions indexed per note; ranking built with a reference index, instead of a full scan per candidate.
- Translation and button enrichment limited to the modified subtrees. Unchanged counts and attributes are not rewritten.
- WebSocket verification and delivery spread over intervals of about 6 ms that yield to the browser and preserve the order of EVENT, EOSE and OK.
- Profile persistence and trust-graph updates batched. Lists already admitted to the graph are not re-verified on every contact received.
- Deletion recovery in stable groups: a new note does not reopen all the existing groups.
- Geist and Space Grotesk (OFL-1.1) variable fonts, already in WOFF2 and split by `unicode-range`: about 132 KiB in total, compared with about 572 KiB of Ubuntu Sans in the previous version. A browser downloads only the subsets the page really uses (Latin is enough for Italian and English). Licences in `public/fonts/LICENSE.txt`.
- Repeated blur and shadows on cards reduced. Local animations and respect for reduced motion kept.

## Legibility and conversations

Interface text is 17 px with metadata at about 14 px; note text is 25 px on desktop screens (from 900 px wide) and 20 px on phones, and the note's author name and metadata grow with it. On narrow screens, filters and actions wrap onto several lines. The primary touch areas that were checked stay at least 44 px. Reference consulted: [Nostrich tokens](https://github.com/nostrichOS/nostrich-client/blob/main/packages/ui/src/tokens.ts). Fonts and palette remain OUTKAST's.

A click on the body or keyboard activation opens the conversation. Links, media, text selection and buttons keep their own actions. The view presents the available ancestors, the selected note and the branches of its replies, even when legacy events do not declare the root. The composer stays between the selected note and the comments; publishing from this view generates a NIP-10 reply. Going back uses the history and keeps the feed position. Large branches can be opened separately; data missing from the chosen relays is not invented.

## Client budgets

| Input or structure | Current limit |
| --- | --- |
| Relay frame | 256 Ki characters; queue 1,024 frames or an estimated 4 MiB in UTF-16; 2,000 messages/s per socket |
| Relay budget exceeded | Close 1009, queue flush and a local suspension of 30 s; a missing ACK is never presented as success |
| Event before hashing | Content and tag values together up to 128 Ki characters, 2,000 tags, 32 values per tag; integers and date checked |
| Public store | 6,000 events or 8 Mi serialised characters; 1,024 separate tombstones |
| Feed | 2,000 notes in memory; the first 40 mounted initially, more on request |
| Statistics and queries | 6,000 interactions; queries up to 10,000 events or 8 Mi characters |
| Public subscriptions | At most 192; rotation after 4,000 events to contain nostr-tools' internal deduplication |
| Relay tracking | 10,000 IDs; relays chosen by the user, with a safety ceiling of 32 |
| Profiles | 800 in memory; up to 200 signed events and 2 Mi characters persisted |
| WoT | 1,000 lists or 8 Mi characters; up to 20,000 candidates and 5,000 second-level contacts. Orbit additionally reads up to 2,000 second-level lists and keeps up to 40,000 third-level accounts |
| Thread | 64 ancestors, 32 reply levels, 1,000 IDs; references in groups of 100 |
| External JSON | 256 KiB read as a stream, 10 s timeout; Blossom uploads up to 120 s |
| Avatars | Native lazy images: four queued at a time, 15 s timeout, no referrer; transfer and size limits are the browser's |
| Zaps | Four concurrent jobs, 64 pending; provider cache 256 and results/errors up to 1,000 each |
| Encrypted inbox | Decryption queue 100; message/wrap cache 2,000, deduplication 4,000 and failures 500 |

These are application budgets, not new Nostr limits. Very large events or lists may be excluded. Caches and tombstones have finite memory; results remain partial and tied to the consulted relays. JavaScript cannot stop the browser from initially receiving a hostile packet and does not replace network defences.

## Privacy and validation

Zap verification is off by default; consent is in the settings, or per note from the More menu. Profile pictures and note images load by default and can be switched off in Settings → Privacy; the text says that the servers contacted see the IP address. Unverified zaps are not counted.

Avatars and note media are native lazy images with no referrer, loaded only near the viewport. They can follow redirects and are not byte-limited by the application (an earlier fetch-to-Blob loader had both protections but could not display hosts without CORS). If an image fails it is hidden and the initial letter stays. NIP-05 JSON, Lightning providers and Blossom responses use the same policy for credentials, redirects, timeout and maximum size. URLs with credentials, local hosts, literal IPs and the main Google domains are refused for these connections and for relays. Syntactic name checks cannot rule out DNS rebinding or public names that resolve to private addresses: browser/network controls are needed as well. Images do not make anyone anonymous.

Malformed profiles are reduced to bounded string fields, including in the search and Lightning paths. Hashes and signatures are verified without inheriting the verification Symbol from modified copies. NWC uses a dedicated pool that closes its relays on detach; tokens and keys stay in memory. When the page closes the connections are closed; a restore from the back-forward cache reloads the interface, which resumes sign-in from the record described in `SECURITY.md` (only "Disconnect" deletes it). The offline shell keeps only the app's own assets and the revision includes fonts, logo and catalogs.

## Static server and DDoS

`deploy/nginx.conf` is a local template for the `dist` directory only, on `127.0.0.1`. No API, proxy, relay or file upload is exposed. It serves allowed paths, denies sources, dotfiles and maps, accepts GET/HEAD and applies CSP, anti-framing, no-referrer, nosniff and browser-feature restriction headers. No access log with IPs, URLs or parameters is written. Hashed assets can be kept; the shell, service worker, fonts and catalogs are revalidated.

Initial limits: 10 requests/s per IP with a burst of 120, 64 active requests/connections per IP and 256 per origin; headers, body, keepalive and timeouts are limited. They must be sized with real traffic and users behind NAT. Behind a TLS terminator only the trusted proxy addresses must be configured to derive the real IP: otherwise the proxy shares the budget of all users. Do not enable generic trust in `X-Forwarded-For`.

Tested with Nginx OSS 1.30.9 compiled in `/tmp` from the [official sources](https://nginx.org/en/download.html), with no system installation or public port. SHA-256 of the archive consulted: `ac9d2bdee6da1f98e12eedf25775048dab2ca2253a4979f54f0402eaaf414039`. Checked: syntax, forbidden files, methods, headers, a real PWA installation and a local burst of 170 requests with 429 responses. The [request limits](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html) and [connection limits](https://nginx.org/en/docs/http/ngx_http_limit_conn_module.html) reduce HTTP abuse; they do not protect against bandwidth saturation. TLS, firewall, system updates and provider volumetric mitigation require the later work on Contabo.

## Checks and remaining margins

65 Node tests and 14 Chromium tests passed at the time of these measurements; `npm audit` reported no known vulnerabilities in the installed dependencies, development ones included. The tests include the Primal #253 payload, modified signatures, memory limits, author-bound deletions, WebSocket queues, oversized JSON streams, avatar redirects, consent, languages, PoW, the PWA and legacy threads. The Nginx check is additional. Current test counts are in [TESTING.md](TESTING.md).

This is not an independent audit or a demonstration of the absence of unknown vulnerabilities. Tests with real signers/wallets/relays and mobile devices, native-speaker review of the translations and server checks before deployment remain. The measurements above describe the 11 December changes; initial loading was optimised further on 12 December, as reported below.

## Optimisations of 12 December 2026

Comparison with the first commit `66cf96d`, published before these changes. Sizes in decimal kB; gzip uses `node:zlib` with the same settings for both bundles. These figures were measured on `main` **before** the Underground Glass redesign was merged; the merged figures follow in the next section.

| Resource | Before | After | Reduction |
| --- | ---: | ---: | ---: |
| Initial JavaScript | 558.8 kB | 338.4 kB | 39.4% |
| Initial JavaScript gzip | 198.0 kB | 115.2 kB | 41.8% |
| Interface logo | 1,260.1 kB | 51.6 kB | 95.9% |
| Regular font for Latin text (Ubuntu Sans) | 319.1 kB | 127.6 kB | 60.0% |

The social pages and their editors, Markdown/DOMPurify and the remote signer are modules loaded on demand. The Nostr imports use the library's specific entry points. The icon cache avoids rebuilding the same SVGs repeatedly, and the translation observer looks for the ancestors of modified nodes without comparing every node with all the others.

Social loading keeps a navigation generation: changing page or identity cancels the pending mount. Loading errors are shown and navigation can be retried. The signer button prevents concurrent requests and rechecks the session before opening the dialog.

The original logo stays in `notices/logo-original.png`; the site uses a 256 px version and separate 192/512 px PWA icons. They are regenerated with `scripts/optimize-assets.py` and a pinned Python dependency, without adding dependencies to the site build.

In the 160-note benchmark, Chromium and 4× CPU, the first measurement of 12 December had 159 ms of blocking over 50 ms, a maximum task of 84 ms and 360 mutations. The last full run recorded 35 ms, 63 ms and 356 mutations respectively. Other optimised runs fluctuated between 9 and 373 ms of blocking; the machine was also busy with builds outside the project. These times are therefore indicative, with no reliable percentage improvement, and do not represent Core Web Vitals collected from real users. The JSON files of the initial run and the last complete one are in `artifacts/performance-baseline-20261212.json` and `artifacts/performance-optimized-20261212.json`.

The initial JavaScript values describe Home's code before optional features are opened. Installing the PWA afterwards also downloads the deferred modules, all the catalogs and the fonts, to keep them available offline: these bytes did not disappear from the overall download. The startup test isolates page loading by disabling the service worker and records the real downloads in `artifacts/performance-startup.json`.

## After merging the Underground Glass redesign (12 December 2026)

The redesign replaced Ubuntu Sans with Geist and Space Grotesk and added a lot of interface (composer tools, scheduling, Orbit cards, palette, persistent sign-in, local relays). Measured on the merged tree with `npm run build && npm run perf:budget`:

| Resource | Merged |
| --- | ---: |
| Initial JavaScript | 466.2 kB |
| Initial JavaScript gzip | 158.4 kB |
| Deferred chunks (on demand) | `social-pages` 157.0 kB, `remote-signer` 33.6 kB, `login-dialog` 2.2 kB, `pow-worker` 28.1 kB |
| Interface logo | 51.6 kB |
| Latin font (`geist-latin.woff2`) | 29.4 kB |

Initial JavaScript grew by about 128 kB (about 43 kB gzip) compared with the 12 December optimisation, which is the real cost of the redesign's features; the social pages and the remote signer are still split out of the entry chunk, and the persistent session restore loads the signer module through the same on-demand loader (`ensureRemoteSession()`). The Ubuntu Sans Latin subsets from the earlier optimisation were removed because nothing references them any more. Possible next steps to claw this back: split the composer extras (GIF, emoji data) and the settings tabs out of the entry chunk.

After `npm run build`, `npm run perf:budget` enforces less than 480 kB of initial JavaScript, 165 kB gzip, 60 kB for the logo and 60 kB for the Latin font. It also verifies that the offline shell includes every chunk and every font. The report is `artifacts/performance-build.json`. The Chromium startup test (`e2e/loading.spec.js`) holds the same 480 kB limit for what Home really downloads.

The tests that still referred to the earlier requirements were updated: the Polls navigation button, the old chat recipient field, and avatars loaded only with consent. Native media can follow redirects and do not have the byte limit of the old Blob loader; switching avatars off prevents their requests, and enabled requests send no referrer.
