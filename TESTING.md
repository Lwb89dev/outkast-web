# Functional verification before deployment

## State of the checks

`npm test` rebuilds the static build and verifies protocol and DOM flows with simulated relays, providers and wallets. The NIP-46 test uses nostr-tools' real RPC implementation over a simulated transport.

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

**Current result (12 December 2026, after the Underground Glass redesign was merged):** 136 Node tests pass; of 55 Playwright tests, 54 pass. The one that does not is `e2e/redesign.spec.js` › "inbox: opens from Messaggi with avatars and last-message previews, no keys shown": it waits for gift wraps to be decrypted and is intermittent (it failed 3 of 6 runs on the unmerged redesign branch too, and most runs on the merged tree), usually seeing one conversation instead of two within its 10 second window. It is a known open issue, not a regression from the merge.

`e2e/performance.spec.js` uses signed notes, simulated relays and Chromium with the CPU slowed four times; it writes the measurements to `artifacts/performance-current.json`. To choose the name: `PERF_LABEL=after npx playwright test e2e/performance.spec.js`. The suite runs one worker so that measurements are not affected by concurrent browsers. It also checks wide regression limits for mutations and the duration of the worst task. `e2e/loading.spec.js` records what Home actually downloads (`artifacts/performance-startup.json`) and that a social page that finishes downloading after the person has left cannot replace Home.

`thread-privacy.spec.js` covers opening by click/keyboard, nested legacy branches, going back, publishing as a reply, the profile-picture switch, redirect-safe avatars and closing oversized frames. `resource-security.test.js` verifies the budgets, tombstones after eviction, the indexes, the queues, the JSON streams and a conversation switch during a pending response. `e2e/composer.spec.js`, `e2e/orbit-cards.spec.js` and `e2e/relays.spec.js` cover the composer tools and scheduling, the Orbit cards, and relay management including local relays.

For the server: after `npm run build`, run `NGINX_BIN=/path/to/nginx NGINX_MIME=/path/to/mime.types node scripts/check-static-server.mjs`. It needs a local Nginx OSS and Playwright's Chromium; it needs neither root nor Docker. The test uses only loopback, closes the WebSockets and the browser's external requests, and stops Nginx at the end. It also checks the real installation of the offline shell and a local burst. No DDoS test is ever directed at third-party services. The results and the limitations are in `PERFORMANCE-SECURITY.md`.
