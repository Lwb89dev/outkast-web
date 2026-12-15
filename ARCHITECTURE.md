# OUTKAST web technical direction

## Jumble reference

Reading of the repository https://github.com/CodyTseng/jumble: primary routes in `src/routes/primary.tsx`, services in `src/services/`, utilities in `src/lib/` and components in `src/components/`.

We adopt its principles of relay exploration and of separating protocol logic from views. The draft stays JavaScript/Vite; a migration to React/TypeScript should be evaluated as a dedicated piece of work. We do not automatically import Jumble's dependency catalogue, its preconfigured remote services or its Android/Electron integrations.

## Current structure

- `src/app/main.js`: bootstrap and main views; coordinates the signer, the relay directory and publishing. `startSession()` is the single path for every way of signing in (extension, remote signer, automatic restore).
- `src/app/social-pages.js`: sections and flows for articles, polls and communities, with subscriptions closed when the page changes. It is loaded on demand through `src/app/lazy-social-pages.js`, which drops a download that finishes after the person has navigated away.
- `src/services/social-content.js`: event construction and validation, article versions, vote counts and moderator checks.
- `src/services/remote-signer.js`: NIP-46 transport on a separate pool, pairing verified by the nostr-tools library, expiry and session cancellation. Loaded on demand together with `src/app/login-dialog.js`.
- `src/services/session-store.js`: what is remembered between page loads so a reload does not sign the person out (see SECURITY.md); validated on read, discarded when malformed. It keeps up to 12 accounts (`outkast-accounts-v1`) and which one is active (`outkast-session-v1`), so the account menu (`src/ui/account-menu.js`, loaded on first use) can switch between them.
- `src/services/signer.js`: common adapter for signing and encryption; comparison of the requested and signed hash, allowed kinds and a session generation check.
- `src/app/login-dialog.js`: explicit remote connection, with no automatic navigation to authorisation URLs.
- `src/services/private-lists.js` and `src/app/list-dialog.js`: legacy NIP-04 reading, new NIP-44 edits, separate handling of public and private content and version checks.
- `src/lib/safe-url.js` and `src/lib/markdown.js`: parser-validated URLs, Markdown without HTML, DOMPurify sanitisation.
- `src/services/messaging.js`: inbox, extension-based encryption, message validation and session lifecycle.
- `src/app/composer.js`: shared composer (media, GIF, emoji, poll and scheduling tools), draft restore and uploads, independent of the page render cycle.
- `src/services/drafts.js`: per-identity draft serialisation and construction of note tags.
- `src/services/scheduled-notes.js`: the local queue of unsigned scheduled notes; signing happens only at send time.
- `src/services/blossom.js`: file hashing, scoped authorisation and public upload, with default and fallback servers.
- `src/services/relay-directory.js`: NIP-65 discovery and destination selection; the number of relays is capped to avoid excessive connections.
- `src/services/zaps.js` and `invoices.js`: zap invoices and checks on amount, expiry and hash.
- `src/services/event-store.js`: shared event cache, replaceable versions, author-bound NIP-09 tombstones and recovery of deletions for known events.
- `src/services/note-stats.js`: aggregation of received interactions and personal state, respecting deletions.
- `src/services/thread.js`: loading of ancestors, root and replies, with detection of missing references and cycle protection.
- `src/services/pager.js`: independent per-relay cursors, inclusive boundaries, deduplication and retry of read errors.
- `src/services/notification-state.js`: read/unread state separated per identity.
- `src/services/profile-discovery.js`: NIP-05 lookup, verification that the key matches, and metadata search.
- `src/services/publisher.js`: per-relay outcomes and retry of the same event only on the missing destinations.
- `src/services/relay-access.js`: NIP-42 approval per identity and relay; unknown relays are never authorised automatically.
- `src/services/zap-receipts.js`: receipt verification, exclusion of unverifiable data and deduplication by payment hash.
- `src/services/social-graph.js`, `orbit-insights.js`, `orbit-pulse.js`: the web of trust (three levels) and the read-only data behind the Orbit cards.
- `scripts/build.mjs` and `public/sw.js`: Vite build and offline cache of static files only, with a revision derived from the build.
- `src/services/nwc.js`: connection separate from the identity signer, encryption negotiation and wallet requests.
- `src/lib/content.js`: safe rendering of text, links, media galleries and quote cards.
- `src/lib/lists.js`: list merging without losing unknown tags or private content.
- `src/lib/routes.js`: internal URLs, route validation.
- `tests/`: protocol, impersonation protection, session switching and DOM flows with simulated relays.

The server distributes static files. Identity keys stay in the extension or the remote signer. The throwaway local NIP-46 key is for transport only: it is kept in the browser so a reload can reconnect, and it is deleted on logout; nsec import and nsec sign-in are not supported. The NWC token and decrypted messages are never written to localStorage. Public/local bookmarks and mutes are separated per identity. Decrypted private parts are never written to localStorage. Drafts and scheduled notes (content meant for publication) and local relays are stored in the browser.

## Next separations

1. Extend the in-memory public cache with IndexedDB, without pouring private data into it.
2. Reduce overlapping subscriptions further and make connection limits configurable.
3. Optimise feed rendering while preserving scroll and media playback during updates.
4. Independent pages and shared components for notes, composer and profiles.
5. Interoperability checks per TESTING.md before release.

## Functional coverage from Jumble

The foundation covers short notes, following, search, profiles, notifications, one-to-one chats, bookmarks and relays. The composer now supports attachments and quotes, and the Lightning flow prepares zaps for a single recipient. Articles, polls, communities and encrypted lists now have dedicated functional flows and tests. Paginated history, undoing interactions, validated zap receipts and selective relay authorisations are integrated. Interoperability tests with real browsers, signers and relays remain. Live streams are deliberately excluded. The comparison with Jumble is a coverage guide, not a claim of parity.

External integrations must have verifiable code and explicit configuration. Translation, if any, goes through a self-hosted LibreTranslate; there is no dependency on Google Translate, Firebase, Google Fonts or Play Services.

## Web interface

`src/ui/shell.js` defines destinations, the responsive shell and note actions. `src/ui/icons.js` imports only the Lucide icons that are used and caches the generated markup; dynamic labels stay DOM text. `src/ui/interface.js` handles the native Orbit, the local theme, accessible names for fields and buttons, and JavaScript animations; it needs no signatures or network calls. The module applies the same checks to pages and dialogs created asynchronously.

`src/ui/feed.js` reconciles notes by ID and generated markup. It keeps unchanged DOM elements when new events arrive; notes that were edited, deleted or excluded by filters are updated or removed. The content renderer and the URL policy remain the barrier for untrusted content.

The stylesheets live in `src/styles/` (tokens, base, shell, feed, social, pages), assembled by the root `style.css`: semantic tokens are in `tokens.css`; the mobile dock appears below 900 px and the Orbit column from 1200 px. The fonts (Geist, Space Grotesk) are local and included in the offline shell. The theme does not keep identity data. Animations use the Web Animations API, with no inline scripts and no CSP exceptions.

## Profiles, trust and relay policy

- `profiles.js` collects kind 0 requests, immediately accepts the first verified event and keeps a public cache of up to 800 profiles in memory and 200 persisted (at most 2 Mi characters), with a five-minute freshness based on retrieval, not on the profile's date.
- `social-graph.js` uses current kind 3 lists, verified signatures and confirmations from distinct authors. Follower lists verify each candidate's latest list and load only when opened; old subscriptions are closed when the profile or identity changes. `follower-counts.js` prefers Nostrich’s public index through the fixed `/api/profile-counts` proxy, then falls back to NIP-45 COUNT (maximum across selected relays, 4-second deadline) and up to 1,000 verified contact lists per unsupported/zero-count relay. Fallback authors are deduplicated; partial counts show “+”. Only numeric counts, source, timestamp and relay scope are cached for one hour, with 400 entries retained for 30 days. A third level is read only for Orbit.
- `feed-policy.js` separates ranking, trust and PoW. Ranking does not depend on recommendation servers and ignores future events. Deleted reactions do not take part because ranking reads the store's current view.
- `relay-policy.js` is the common limit for reads, history and publishing. It closes and recreates subscriptions when the selection changes, and refuses publishing aimed at a foreign relay. The directory keeps NIP-65 support interoperable, but the app uses `configuredOnly`, with no per-contact expansion. NWC receives the explicit pool, separate from the public policy. Messaging has a separate bounded routing facade on the verified transport: signed NIP-17 inbox lists determine the exact DM relays without changing the feed selection or AUTH approvals.
- `pow-worker.js`, `mining.js` and `mining-validation.js` isolate the CPU work and verify that the nonce and difficulty are the only change to the template before signing. The worker is a local asset included in the offline shell.
- `event-verification.js` recomputes the canonical hash and does not inherit signature memoisation from a copied or modified object; it keeps a bounded cache of signature verification, tied to hash and signature.
- `profile-card.js` handles avatars and accessible popovers; `feedback.js` produces animations and local audio only after successful actions. The decorative animation does not include the interactive content.

## Localisation

`src/i18n/index.js` selects the language from the browser or the per-identity preference and updates only known UI strings. User content is marked `data-user-content` and is not translated. Placeholders are replaced in a single pass, without reinterpreting the inserted text. The catalogs are local, precached JSON assets; the shell revision includes their content. The models are used only for offline generation and are not a dependency of the site.

## Performance and input control

`guarded-socket.js` limits frames, queue and rate before Nostr is read, and spreads verification over short intervals. `event-verification.js` checks shape and size before hashing. `bounded-collections.js`, the store and the pool limit caches and subscriptions; nostr-tools' internal deduplication structures are renewed in long streams.

`updateFeed` receives rows with an input revision and keeps the DOM unchanged, including the thread composer. Ranking and statistics use reference indexes. The UI observers process the changed subtrees. The graph uses only lists that were already verified and updates in blocks.

`privacy.js` holds the preferences for profile pictures, note media and zap verification: pictures and media load by default and can be switched off, zap verification is off until the person agrees. `remote-json.js` limits responses, redirects, credentials and timeouts; `src/ui/remote-avatars.js` loads native lazy images four at a time with validated URLs and no referrer. NWC has a dedicated pool, closed on detach. The details of the budgets and trade-offs are in `PERFORMANCE-SECURITY.md`.

The shared `services/trending.js` scorer ranks distinct people, quotes and verified zaps for the trending feed and Orbit. Candidate reads stay bounded to 400 authors / 1,200 notes, with engagement collected for at most 120 candidates in batches of five, separately for `#e` and `#q`, with three concurrent queries and a five-minute reuse interval. Windows are inclusive 1/4/24-hour ranges, adapted for selected-relay coverage rather than Nostrich's server-side global index. No new backend or third-party trending endpoint is introduced.

`ui/emoji-catalog.json` vendors all 3,963 Unicode 18 fully-qualified sequences and loads only with an emoji picker. The common browser renders a page of at most 96 Unicode entries or 36 mascot entries at a time. `public/emoji/outkast/` contains 132 original SVG sources and transparent 256px PNGs; PNGs cache on demand rather than during service-worker installation. Native emoji pictures honor the media privacy switch. Public NIP-30 URLs use `https://outkast.app/emoji/outkast/`; production serving allows cross-origin embedding for that directory only. Drafts preserve the chosen emoji metadata; kind-1 notes and kind-7 reactions carry standard `emoji` tags. Publishing the optional kind-30030 pack is a separate explicit action and preserves the existing kind-10030 list.

The production follower-count route is a fixed Nginx upstream to `https://nostrich.org/api/counts`, with a single validated public `pubkey`, verified TLS and no forwarded browser headers or request body. Vite development/preview uses `scripts/profile-counts-proxy.mjs`, which also bounds the JSON response and returns only the follower number. `follower-index.js` bounds and validates the response in the browser; failures return to the relay path. The endpoint is not part of the service-worker cache.

Media links are tokenized once before checking their extension (`lib/media-urls.js`). Quoted thumbnails and profile Media tabs share this scanner, avoiding repeated greedy regex searches over long URL-like content. The regression fixture is a valid 120,000-character event containing repeated URL prefixes.

Long relay subscriptions finish their initial history before rotation. Replacements request `limit: 0` (NIP-01 live-only), overlap the old stream until EOSE and deduplicate events across the handoff. This prevents a history larger than the recent-ID window from replaying endlessly during idle sessions. The cached filter’s normal limit is restored after EOSE so subsequent socket reconnections can recover offline events; explicit relay changes still load history.
