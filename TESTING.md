# Functional verification before deployment

## State of the checks

`npm test` rebuilds the static build and verifies protocol and DOM flows with simulated relays, providers and wallets. The NIP-46 test uses nostr-tools' real RPC implementation over a simulated transport.

The jsdom integration tests (`tests/ui.test.js`) run the real client against simulated relays through `tests/helpers/ui-client.js`. They never wait a fixed time and then look: each step waits, with a bounded poll, for the state it needs, because how long the client takes depends on the machine. The harness always tears the client down in a `finally` (relay replies, sockets, timers, window), so a failed assertion cannot hang the run. To check a change against a slow machine, run them with the CPU contended, for example `taskset -c 0 sh -c 'yes >/dev/null & yes >/dev/null & node --test tests/ui.test.js; kill %1 %2'`. `tests/deploy-config.test.js` checks `deploy/nginx.conf` against the real build output (everything the page loads and the service worker precaches must be served, the CSP and the security headers must hold) without needing nginx.

`npm run test:ui` adds Chromium tests on the CSP build: navigation through every section, composer and quotes, publishing with a simulated signer, the remote dialog, mobile Orbit, theme persistence, keyboard use and reduced motion. It verifies the absence of overflow, primary touch targets of at least 44 × 44 px and WCAG A/AA accessibility through axe on the screens it checks. It produces screenshots in `artifacts/`. The desktop test also checks that no external HTTP requests start; the WebSockets are replaced by simulated local relays.

The suite does not certify full accessibility on its own: screen readers and real devices remain to be checked. The tests below have not yet been run on real accounts, relays and wallets. No deployment is authorised or needed to run them: localhost or a private HTTPS preview can be used.

## Preparation

1. Run `npm ci` and `npm run dev`, or `npm run build` and `npm run preview` to try the CSP build and the PWA.
2. Prepare two controlled throwaway identities, one in the NIP-07 extension and one in a NIP-46 remote signer. Connect the second with a bunker or nostrconnect: the app implements no nsec login or import.
3. Prepare at least two test relays, a Blossom server with CORS and, for the Lightning check only, a test wallet/provider with an explicitly agreed amount. Payment tests must not be confused with the automated tests, which spend no funds.
4. Note the browser, extension/signer, relays, build version and any service limits. Use fictitious data in published content.

## Functional matrix

| Area             | Test                                                                                                       | Expected result                                                                                                                                                      |
| ---------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in          | Extension, bunker, correct/wrong pairing, cancellation, reload, and logout                                 | Correct identity, no nsec requested; the session is restored after a reload and cannot complete operations after logout; "Disconnect" removes the saved record.      |
| Publishing       | One destination accepts and one fails; then Retry                                                          | Partial state visible; the same ID is republished only to the missing destination.                                                                                   |
| Events           | Publish from one client and delete from the other; simulate a deletion from a different author            | Removal only if the author matches; deleted articles do not return to an old version.                                                                                |
| Conversations    | Open a nested reply directly, with ancestors not yet loaded                                                | Root and parents are fetched; any references that are unavailable are indicated without showing deleted content.                                                     |
| Interactions     | Like/repost, reopen, undo from both clients                                                                | Personal state is consistent and counts are updated according to the events received.                                                                                |
| Feed             | A specific relay, following on dedicated outboxes, and pagination                                          | Content from the declared relays; no duplicates between pages; old responses are not mixed in when the page changes.                                                 |
| Messages         | Two conversations, earlier messages, a background tab and re-reading                                       | Separate messages, correct unread counts in the session and loadable history. No decrypted text in localStorage.                                                     |
| Chat errors      | Refuse a decryption; make the send or only the personal copy fail                                          | Visible errors and an explicit retry; the send is repeated on the same gift wraps, without re-signing the copies already prepared.                                   |
| Notifications    | Mentions, reactions, comments, approvals, filters, read state and earlier pages                            | Badge and read state separate per account; links to the correct destination.                                                                                         |
| Profiles         | Search by name and NIP-05, wrong identifier, redirect, follows list                                        | Lookup without redirects, a match declared only with the correct key; following keeps the public key.                                                                |
| Search           | Notes, articles, people, polls, communities, hashtags and Nostr references                                 | Matching results and correct navigation; relays without NIP-50 produce no visible foreign results.                                                                   |
| Saved            | Notes, polls, articles and communities; public/private parts; account switch                               | References preserved; private items in memory, never added to the public export buttons; accounts separate.                                                          |
| Articles         | Creation, drafts, preview, editing, nested comments and history                                            | Stable address and original date; correct versions and earlier comments recoverable.                                                                                 |
| Polls            | Single/multiple, changing a vote, votes after expiry, history                                              | Latest valid vote per key; no late vote counted.                                                                                                                     |
| Communities      | New definition, moderators, membership, proposal, approval, withdrawal and history                         | Only approvals from current moderators are recognised; unauthorised deletions do not hide posts.                                                                     |
| Relays           | Disconnection, coming back online, a discovered relay that requires AUTH, revocation                       | Subscriptions restored; no AUTH signature towards unknown relays before approval; diagnostics updated.                                                               |
| Local relay      | Add `ws://localhost:…` and a non-loopback `ws://` address                                                  | The loopback relay needs an explicit confirmation and is never written into published lists; the other address is refused.                                           |
| Upload           | A valid file, a server without CORS, a file that is too large, and an account change during the upload    | Authorisation limited to server/hash, understandable errors and no attachment inserted into another account's draft.                                                 |
| Scheduling       | Schedule a note, close the app past the due time, reopen                                                   | The note stays unsigned locally; after reopening it waits for an explicit publish/cancel choice; a failed send stays in the queue.                                   |
| Zaps             | A prepared invoice, explicit payment, an authentic receipt, false amount/provider/description and duplicates | Only validated receipts in the totals; the same invoice is not counted twice. On a timeout, check the outcome in the wallet before deciding on a new attempt.        |
| PWA              | Installation, a new build and offline start                                                                | The shell is available offline; no cache of messages, NWC tokens or provider responses.                                                                              |
| Hostile content  | Open the Primal fixture, Markdown with HTML/script/iframe and disguised links                              | Inert content; no signature or payment request. The build CSP is active. Do not download or run the external scripts the fixture mentions.                           |

## Closing the tests

Record the outcomes and the IDs of the test events, clean up the content with deletion requests and revoke the temporary connections in the signers/wallets. Keep in the repository only results that contain no credentials. Deployment remains a later phase.

## Profiles, ranking, WoT and languages

The suite verifies batched profile requests and immediate resolution, restoring the signed cache, rejection of modified profiles and disallowed avatar URLs, current list versions and independent confirmations. It covers the four orderings and the closed filter when no network exists yet, verification of mining, and rejection of publishing to foreign relays.

In Chromium it runs the real PoW Worker with a simulated signer, cancellation and keeping the draft, avatars and menus on hover, followers/following, blocking and DMs, language preferences separate between guest and identity, layout in 27 languages, and installation of the offline shell with catalogs and worker. The HTTP tests with fixtures block Service Workers so that image interception is possible; a separate test enables the real Worker and checks the offline cache. The relays, signers and payments of the functional flows remain simulated.

The initial relays were probed read-only: nos.lol and relay.primal.net returned a signed note and relay.damus.io completed EOSE. No test events were published to these servers. Availability and propagation can change; the probe is not a future guarantee. Native-speaker review of the catalogs, real mobile browsers and tests with throwaway identities/wallets remain to be done before deployment.

## Performance and hardening

**Historical result (12 December 2026, after the Underground Glass redesign was merged):** 136 Node tests pass; of 55 Playwright tests, 54 pass. The one that does not is `e2e/redesign.spec.js` › "inbox: opens from Messaggi with avatars and last-message previews, no keys shown": it waits for gift wraps to be decrypted and is intermittent (it failed 3 of 6 runs on the unmerged redesign branch too, and most runs on the merged tree), usually seeing one conversation instead of two within its 10 second window. It is a known open issue, not a regression from the merge.

`e2e/performance.spec.js` uses signed notes, simulated relays and Chromium with the CPU slowed four times; it writes the measurements to `artifacts/performance-current.json`. To choose the name: `PERF_LABEL=after npx playwright test e2e/performance.spec.js`. The suite runs one worker so that measurements are not affected by concurrent browsers. It also checks wide regression limits for mutations and the duration of the worst task. `e2e/loading.spec.js` records what Home actually downloads (`artifacts/performance-startup.json`) and that a social page that finishes downloading after the person has left cannot replace Home.

`thread-privacy.spec.js` covers opening by click/keyboard, nested legacy branches, going back, publishing as a reply, the profile-picture switch, redirect-safe avatars and closing oversized frames. `resource-security.test.js` verifies the budgets, tombstones after eviction, the indexes, the queues, the JSON streams and a conversation switch during a pending response. `e2e/composer.spec.js`, `e2e/orbit-cards.spec.js` and `e2e/relays.spec.js` cover the composer tools and scheduling, the Orbit cards, and relay management including local relays.

For the server: after `npm run build`, run `NGINX_BIN=/path/to/nginx NGINX_MIME=/path/to/mime.types node scripts/check-static-server.mjs`. It needs a local Nginx OSS and Playwright's Chromium; it needs neither root nor Docker. The test uses only loopback, closes the WebSockets and the browser's external requests, and stops Nginx at the end. It also checks the real installation of the offline shell and a local burst. No DDoS test is ever directed at third-party services. The results and the limitations are in `PERFORMANCE-SECURITY.md`.

## 13 December 2026: reactions, sharing, trending and complete emoji sets

188 Node tests pass. All 81 distinct Playwright cases have passed across the complete run and the final targeted rerun (14 cases). The complete run passed 79 cases; the two legacy tests still assumed the old Hearts category for fire and follower-list-derived `1+` counters. Their fixtures/expectations now use search and NIP-45 COUNT, and both passed on rerun. The previously intermittent inbox case passed in this run.

New checks cover the single heart on hover, focus and a 320px phone; copy-link and encrypted chat forwarding with no send before confirmation; distinct-person trending, quotes, verified zaps, one author per chart and 1/4/24h windows; all 3,963 official Unicode sequences; all 132 SVG sources and transparent 256px PNGs; NIP-30 reaction/note tags, draft persistence, explicit kind-30030 publication, kind-10030 preservation and account-change guards. The earlier DM read-all, Blossom notification, pixel theme and persisted COUNT-cache checks remain green.

## 15 December 2026: inbox routing, reactions, reply context and follower index

216 Node tests pass. Thirty relevant Playwright cases passed across the targeted run and final ten-case rerun; the one corrected test expectation concerned Italian formatting of a four-digit number. Build and startup budgets pass. A broader UI run was interrupted before completion and is not included in this result.

Regression coverage includes inbox relays absent from the feed selection, a burst exceeding 100 encrypted messages, retrying failed decryptions, keeping decrypted chat DOM/drafts between visits, custom/Unicode reaction pictures, fetching an unfollowed parent and its working reply/reaction actions, mobile conversation rails, indexed follower counts and cache persistence, unsupported/zero COUNT fallbacks, duplicate authors, invalid signatures and failed index responses. Proxy checks reject extra parameters and write requests and verify that incoming credentials are not forwarded.

A read-only call through the actual Vite preview proxy returned 1,726 followers for the reported public profile. No events were published. The production Nginx template was statically checked; its live integration check was not run because Nginx is unavailable on this machine. Deployment still needs the rendered proxy route and a trusted CA bundle path as documented in README.

The production build and performance budget pass (455,459 startup JS bytes; 154,243 gzip). The Unicode catalog and mascot index load on demand; mascot PNGs cache only when requested. Production Nginx routing and header inheritance are checked statically; `scripts/check-static-server.mjs` also checks cross-origin image headers when an Nginx binary is available.

## Final debugging: idle sessions and Brave (15 December 2026)

The full suite passed 102 cases in Chromium and 103 in the installed Brave, using isolated temporary browser profiles and synthetic relays/signers. The additional Brave case advances one hour of idle refreshes, checks bounded DOM/request activity and verifies that navigation and typing remain responsive. All 220 Node tests and the build/startup budgets pass.

Two independent stalls were reproduced and fixed. Greedy media-link scanning over a valid 120,000-character event blocked a Chromium task for 11,900 ms with 4× CPU slowdown; the same regression fell to 119 ms after tokenizing URLs first (146 ms in the initial Brave run). Long-lived relay rotation could replay history larger than its 4,000-ID cache indefinitely: a 5,000-event fixture generated 100,000 callbacks in 80 ms. The fixed handoff delivers 5,000 callbacks and rotates once to a live-only request. Tests cover completing initial history, overlapping old/new streams without duplicates, accepting backdated gift wraps, restoring history limits for socket reconnects and fetching history after an explicit relay change.

The production Nginx integration remains unexecuted because no Nginx binary is installed; its template, TLS verification and static serving restrictions are covered by the existing configuration checks.

## Quote composer dialog (15 December 2026)

221 Node tests and all 22 relevant Brave cases pass (composer, repost actions and the new quote dialog). Build and startup budgets pass. Coverage verifies the visible quote preview, no raw reference in the editable comment, separate saved quote/page drafts, emoji insertion into the correct composer, unique DOM IDs, Escape/focus restoration, 320/390 px layouts, quote publication from a thread without reply tags, error/retry, cancellation while signing without sending an event, and scheduling without clearing the main draft. Screenshots are in `artifacts/quote-dialog-desktop.png` and `artifacts/quote-dialog-mobile.png`.

## Optional follower index hardening (15 December 2026)

275 Node tests pass, including the production build. All 25 relevant Brave cases pass (inbox/media/themes, settings, strict CSP and redesign regressions). The startup budget passes at 468,137 JavaScript bytes / 158,529 gzip. The final configuration-generator change was checked with the 51-case proxy hardening suite.

Both Vite and the Nginx JavaScript adapter run the same malicious-upstream matrix: active HTML/JavaScript, wrong MIME, malformed JSON, unsafe fields, invalid UTF-8, streamed/declared/multibyte oversize bodies, unsupported encodings, redirects and upstream failure. Tests verify fresh numeric-only JSON, stripping all upstream headers, no incoming IP/credentials/body forwarding, deduplication, bounded stores, cache expiry, exponential backoff and recovery, total response deadlines, locking and discarding late transport results, API rate limits and static-request isolation. Client tests verify default-off consent, identity separation, resetting preferences, cache invalidation and an in-flight consent change. Brave exercises enable/disable, reload persistence and working relay counts/navigation during an index outage.

The production adapter is executed under Node with mocked Nginx request/fetch/shared-store objects. Generated configurations preserve CSP and separate API zones, select QuickJS explicitly, and fall back to a plain Nginx/static-only configuration without any module. No Nginx/njs binary is installed here: real production syntax/runtime, shared-memory behavior across workers, and rate-limit isolation still require the target-server check described in [the deployment guide](docs/FOLLOWER_INDEX.md). No server configuration or deployment was changed.
