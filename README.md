# OUTKAST web — client foundations

A Nostr client with static application files. The browser talks to relays directly; a narrow same-origin endpoint can supply public follower counts from Nostrich’s index (enabled by default, toggleable in Settings → Privacy, with automatic relay fallback). There is no OUTKAST relay, no Google service, no telemetry, no custodial wallet and no rewards.

## Development

Use Node.js 24.15+ (or 22.22.2+, or 26+) for the development and test tooling.

```sh
npm ci
npm run dev
npm test
```

`npm run build` produces `dist/`. The tests rebuild the application first and use simulated relays and wallets: they never publish real events and never spend funds.

The development and preview servers include the follower-count endpoint. **Settings → Privacy → Conteggio follower tramite Nostrich** is enabled by default and can be turned off per identity. Set `OUTKAST_COUNT_INDEX=off` to disable the dev/preview endpoint as well. Playwright disables it and supplies synthetic responses.

The default production template remains usable with ordinary Nginx and serves the API as JSON `503 {}`; all client features use the relays. Render `__DIST__` and `__PORT__` as before, or use `node scripts/render-static-config.mjs --dist dist --port 4188`. To enable the index, see [the optional Nginx deployment](docs/FOLLOWER_INDEX.md). It uses the HTTP njs module inside Nginx, without a permanent Node backend. Do not retain the old raw `proxy_pass` location: both production and development now validate and rebuild the response using the same policy.

## Performance checks

Home loads only its own initial code. The social editors, Markdown and the remote signer are loaded when the matching feature is opened, and the PWA shell keeps those modules for offline use. The self-hosted fonts are split by `unicode-range`, so a browser downloads only the subsets the page actually uses.

```sh
npm run build
npm run perf:budget
npm run test:ui
```

`perf:budget` checks the initial JavaScript, the logo and font sizes, and that every module is present in the offline cache. The Chromium tests also check the real downloads of Home, a page change while a download is still in flight, and offline opening of features that were never visited. Measurements and limits are in [PERFORMANCE-SECURITY.md](PERFORMANCE-SECURITY.md); local reports are written to `artifacts/performance-*.json`.

The optimised logo and icons are already included. To regenerate them from the originals in `notices/`, follow the instructions in the optional script [optimize-assets.py](scripts/optimize-assets.py), with the Python dependency pinned in `scripts/assets-requirements.txt`. They are not needed to build or run the site.

## The OUTKAST interface

The web client takes the logo and palette of the Android app into the **Underground Glass** identity: smoked glass with an ember accent (#FF6338), floating panels, an open editorial feed and a contextual **Orbit** panel. Underground Glass remains the default. Light, OLED, system, Pixel light and Pixel dark themes are available; the two pixel themes use local monospace fonts, opaque surfaces and hard edges; reduced transparency, density and motion can be adjusted in Settings → Appearance. Fonts (Geist and Space Grotesk) and Lucide icons are served locally, with no CDN, Google Fonts or Google services. See [docs/UNDERGROUND_GLASS_DESIGN_SYSTEM.md](docs/UNDERGROUND_GLASS_DESIGN_SYSTEM.md) and [docs/UI_UX_REDESIGN_REPORT.md](docs/UI_UX_REDESIGN_REPORT.md).

Navigation is a side rail on desktop and a dock on mobile (below 900 px) with Home, Discover, Notifications, Messages and a menu for the rest. On narrow screens Orbit opens as a sheet from the header and lists every section. Primary controls have touch targets of at least 44 px; notes have labelled actions and a menu for secondary options. The composer keeps attachments expandable and supports Ctrl/⌘ + Enter. For guests it starts compact; after sign-in the welcome gives way to the feed.

Header transitions, dialog opening, button feedback and toasts use the Web Animations API and respect `prefers-reduced-motion`. Unchanged notes stay mounted during updates, preserving already loaded media, menus and the scroll anchor. Media detection scans links once before checking extensions, so long URL-like text cannot repeatedly block the main thread while rendering quotes or filtering the Media tab. Long-lived relay streams renew without replaying their full history, preventing repeated event storms after leaving the page open.

Choosing **Quote** from a note or the repost menu opens a modal composer with the quoted note’s preview. Its comment, attachments, emoji and schedule have a separate draft per account and quoted note; closing or publishing it preserves the page’s existing draft. The Nostr reference is added when building the event, outside the editable comment. Quoting from a thread produces a quote without reply markers.

For repeatable visual checks:

```sh
npx playwright install chromium --only-shell
npm run test:ui
```

The command builds and starts a temporary preview, uses simulated relays and signers, and checks navigation, keyboard use, accessibility with axe, and mobile/desktop widths. To exercise an installed Chromium-based browser with an isolated temporary profile, set `OUTKAST_E2E_BROWSER=/path/to/browser` (for example `/usr/bin/brave`). Screenshots are written to `artifacts/`.

## Profiles, feeds and anti-spam

Profile pictures from public HTTPS hosts load by default and can be switched off in Settings → Privacy; the initial letter is the fallback. They are native lazy images: loaded only near the viewport, four at a time, with a 15 second timeout and no referrer. Local URLs, literal IPs, non-HTTPS URLs and the main Google domains are excluded. Native images can follow redirects and have no byte limit, and the image server sees the reader's IP address; the Privacy switch exists for exactly that reason. Photos, video and audio attached to notes follow the same pattern with their own switch ("Load note images"); notes marked sensitive stay blurred and inert until revealed. Notification previews use the same media renderer, including extensionless Blossom hashes, image metadata and the lightbox. Names use a verified public cache and batched kind 0 requests: they are updated on the first event, without waiting for the relay directory.

The profile card opens on hover, focus or tap of the avatar. Its actions are follow, DM, local block and mute. With the keyboard, Arrow Down enters the actions and Esc closes the card. Blocking hides content and prevents DMs in this client; muting leaves DMs available. Lists are separate per identity, and a block is never published as a public list.

The following list comes from the profile’s latest signed kind 3 event. Follower counts prefer Nostrich’s public index (`https://nostrich.org/api/counts` through `/api/profile-counts`) by default and can be switched off in Settings → Privacy. Nostrich receives the queried profile’s public key and the OUTKAST server’s IP, without directly receiving the browser’s IP. No incoming headers, cookies, credentials, bodies or private Nostr data are forwarded. If the index is disabled, unavailable, or fails validation, follower counts automatically fall back to the selected relays using NIP-45 `COUNT` plus a bounded fallback of up to 1,000 verified contact lists per relay that does not answer or answers zero. Relay counts are never summed; fallback authors are deduplicated and partial results show “+”. The interface identifies the source. Counts stay fresh for one hour in a cache of 400 profiles retained for 30 days; unknown responses never become zero. Changing relays or the Nostrich setting invalidates the visible cache. Opening the follower list separately verifies candidates’ latest signed lists. [Privacy, limits, deployment and rollback](docs/FOLLOWER_INDEX.md).

- **For you**: freshness, closeness in the network and interactions from distinct authors.
- **Following**: chronological order of direct contacts. “Notes and replies” shows each reply below its parent note, with a connecting avatar rail; missing parents are fetched in batches and content filters still apply.
- **Friends of friends**: authors endorsed by the current lists of the contacts, in chronological order.
- **Trending**: selectable 1/4/24-hour windows, distinct-person engagement and one note per author. The score follows Nostrich: zappers ×3, reposts ×2, quotes another ×1, replies ×2 and reactions ×1; a bounded sats bonus requires two distinct verified payers. Already-verified NIP-05 adds five. Self-engagement, deleted interactions, duplicates and sensitive notes are excluded. Candidates and interactions load even when the initial ranking is empty; Orbit uses the same score within its trusted network.

The web of trust is on by default after sign-in and covers yourself, your direct contacts and the second level. The threshold is configurable from one to five independent endorsements. Without contacts the protected feed stays empty or contains only your own notes: it never silently falls back to the public feed. Guests are not given a simulated personal network. Building it reads the contact lists of up to 500 contacts and keeps up to 5000 second-level authors; the status shows the coverage received. Contact lists come from at most three relays, two blocks at a time, after the notification history has arrived, and skip relays that asked the client to slow down. WoT and anti-spam reduce spam without promising its absence. Orbit's trending cards read a wider three-level web (follows, their follows, and theirs, from up to 500 second-level contact lists); the third level only widens what Orbit may call traction and never feeds the protected timeline.

The filter also considers verified NIP-13 proof of work, excessive mentions and hashtags, repeated links and invisible characters. Proof of work does not override the WoT. New notes mine 12 bits by default in a Web Worker; the difficulty and the reading threshold are configurable. Mining is capped at 20 seconds, can be cancelled while keeping the draft, and the result is compared with the original text before a signature is requested. Browsers without Worker support do not enable mining.

The sounds for likes, publishing and NWC-confirmed zaps are synthesised locally with Web Audio, after a user gesture. Volume and mute are in the settings. There are no external audio files, trackers or autoplay on open.

## Languages and local catalogs

The UI is available in the **24 official EU languages plus Chinese, Japanese and Russian**. The browser decides the first choice; a manual preference is stored per identity, while the guest preference stays separate. A Nostr key is never assumed to reveal a person's language. Names, posts, articles and messages written by users stay in their original language. Dates use the active locale.

The JSON catalogs are in `public/locales/` and are part of the offline shell. `src/i18n/source.json` records the interface messages. Coverage and placeholders are checked by the tests. There is no translation service at runtime and no user data is sent to any model. New interface strings are written in Italian in the templates; other locales fall back to English until the machine translation is rerun.

The catalog base was generated **locally** with M2M100 (MIT) and OPUS-MT for Maltese (Apache-2.0), with manual corrections for the main controls. The longer texts, especially those about payments, still need a native-speaker review before production. The exact model revisions are in `public/locales/provenance.json`. The optional procedure is `scripts/translate-catalogs.py`; the site needs neither Python nor models to work.

```sh
node scripts/extract-ui.mjs
node scripts/sync-locales.mjs
# Only to regenerate the catalogs: a Python environment with the dependencies documented in the script.
python scripts/translate-catalogs.py
node scripts/apply-locale-overrides.mjs
```

## Features

- Global or single-relay feed, following, pagination.
- Sign-in with a NIP-07 extension or NIP-46 with a bunker and nostrconnect pairing. No nsec sign-in. The browser remembers *how* to reconnect (the extension's public key, or for a remote signer the signer's relays and this browser's throwaway transport key — never the account key) so a reload does not sign you out; "Disconnect" removes the record. See [SECURITY.md](SECURITY.md).
- Notes and hashtags, NIP-10 replies, quotes with clickable Nostr references and quote cards, reactions and reposts with personal state and undo. Received NIP-09 deletions are applied only when signed by the right author; deleted article versions do not come back.
- An independent composer with local drafts per identity (and per conversation): it keeps text, reply and attachments across pages and restarts. Tools for photos/video, GIFs, polls, emoji and scheduling. A scheduled note is a local queue of unsigned notes, signed and sent only while OUTKAST is open.
- Public Blossom uploads (BUD-02/BUD-11): images, video and audio up to 25 MB; authorisation limited to server and hash, descriptor verification and `imeta` metadata. Every profile starts with two default Blossom servers (editable), and the other servers are tried when one fails.
- Profiles and metadata editing, keeping the fields the form does not manage. Every profile has tabs for notes, replies, reposts, media and long-form articles, and its picture opens enlarged.
- NIP-50 search for notes, people, articles, polls and communities, with local filtering and pagination, plus an advanced search with operators. NIP-05 lookup and verification without redirects, opening of public Nostr references and browsing of a profile's follows. A Ctrl/⌘+K command palette searches locally and makes no network request while typing.
- Conversations with root and ancestor recovery, ordered replies and an indication of missing earlier messages. Notifications with filters, read/unread state per identity, badges and history.
- Local bookmarks and mutes, separate per identity, import and management of public and private NIP-51 lists. Saved items made in other Nostr apps (the standard list, bookmark sets and the old list) are imported when you connect, and again on request; items you removed here are not brought back. Unlocked private items stay in memory only. The editor preserves other tag types, also reads legacy NIP-04 lists and encrypts new changes with NIP-44.
- One-to-one NIP-17/NIP-44/NIP-59 chats with a compatible extension or remote signer: separate conversations, unread counts for the session, a Mark all as read button covering inbox and requests and updating the navigation badge, paginated history, queued decryption, an error with an explicit retry that reuses the same gift wraps. Partial sends retry only the missing copy. Messages are decrypted in memory only. Inbox reads and encrypted deliveries use the exact NIP-17 inbox relays independently of the feed selection. Reconnect retries failed decryptions; an initial multi-relay burst is queued without the former 100-message cutoff.
- NWC NIP-47: in-memory connection, NIP-44/NIP-04 negotiation and explicit payment of BOLT11 invoices. Responses are correlated with the request and the wallet.
- Statistics received from relays for direct replies, reactions and reposts, updated by deletions; zap totals deduplicated by payment hash, including only verified receipts.
- Personal NIP-65 relays: load/publish your own read/write list and choose the relays you use. There is no four-relay cap (a safety ceiling of 32 applies). The client applies a policy that limits reads, history and publishing to the selected relays and never opens contacts' outboxes automatically. A local `ws://` relay is accepted only for `localhost` or `127.0.0.1`, added manually with an explicit confirmation. NWC and the remote signer use separate connections that the user requests explicitly.
- Reconnection of relay subscriptions, diagnostics of connections and publishing, explicit retry only on the relays that did not accept the event. Optional NIP-42 authentication, revocable per relay and identity, including relays discovered through the directory.
- NIP-57 zaps from profiles and notes: creates an invoice bound to the signed request and the amount, shows it as a QR code to scan with a Lightning wallet (drawn locally as inline SVG, nothing is sent anywhere), and pays with NWC or copies it to the wallet. Paying without a linked NWC wallet is shown as an error, with a red button that opens the wallet setup.
- Custom emoji reactions (NIP-30 over NIP-25): pick one from your emoji list (kind 10030, with the packs it points at) or add one by name and https address; the list is edited without touching anything else in it. The reaction button displays the chosen custom or Unicode emoji and opens the picker on hover, click or keyboard activation, on desktop and phones. Share is the last action: copy an absolute note link or choose a person and explicitly forward an encrypted NIP-17 note reference.
- The complete Unicode 18 keyboard catalog (3,963 fully-qualified sequences), with search, skin-tone filters and paged categories. OUTKAST adds 132 original orange mascot expressions, available in the composer and reactions. Notes retain their NIP-30 emoji tags across draft reloads. The optional Publish set button signs a kind-30030 pack and adds its address to the existing kind-10030 list; opening or using a built-in face does not publish a pack. See [the assets, prompt and regeneration guide](docs/OUTKAST_EMOJI.md).
- A PWA whose interface works offline, with a cache limited to static files. It needs HTTPS or localhost; the Nostr network still needs a connection.
- Local saves and NIP-51 lists also for articles, polls and communities, keeping public and encrypted references distinct.
- NIP-23 articles: browsing (Following / Web of trust / Global scopes), creation, local drafts, Markdown preview, editing with a stable address and original date, deletion request, NIP-22 comments and replies.
- NIP-88 polls: creation with single or multiple choice, expiry, public voting and results using the latest valid response per public key. Polls appear in the feed; they have no navigation entry.
- Moderated NIP-72 communities, presented as subreddit-style cards: browsing, creation and editing of metadata and moderators, public NIP-51 memberships, NIP-22 proposals and replies, approvals by current moderators, withdrawal of your own approvals and deletion of your own posts.
- Notifications also for comments and approvals, opening the correct note, article or community.
- Orbit, the contextual side panel, with three data cards — what is going on (hashtags), trending notes and people to follow — plus your relay network. Topics have 4/12/24-hour windows; notes have 1/4/24-hour windows (24 by default, remembered locally). They read only from your web of trust, store nothing beyond the session and never show sensitive notes.
- Internal URLs for pages, profiles, conversations, articles, polls and communities, with browser history.

## Current limits

This is a development foundation, not a finished release. Results depend on the configured relays: search is not an index of all of Nostr and feeds load a limited amount. Deletion is a request to relays, not a guarantee of erasure.

Chats support only one-to-one kind 14 conversations; groups and encrypted attachments are not supported yet. History is loaded progressively from the available relays. Discovered relays that require authentication appear among the requests in the settings: signing is allowed only after explicit authorisation for the current identity. The extension may ask for permission to decrypt each message. The chosen relays must accept gift wraps.

Bookmarks and mutes stay local until the sync buttons are used. The buttons that add public items preserve private content and never promote unlocked items to public ones. The full editor allows removing or moving the managed items and checks that the remote version has not changed before saving. Encrypted items must be unlocked again after logout or after the tab is closed.

Drafts are stored in plain text in the browser: they contain text meant for publication, not private messages. Scheduled notes are stored the same way, unsigned. Uploads are public and keep the file's original metadata — photos keep their EXIF, including location, which OUTKAST does not strip yet. The Blossom server must support CORS.

Zaps support a single recipient, with no splits. Amount, expiry and description hash are checked before payment; cryptographic verification of the BOLT11 signature is left to the wallet. A payment is confirmed only with a preimage that matches the payment hash. After a timeout, check the outcome in the wallet before retrying. Receipts are checked for the Nostr signature, the signed request, recipient/target, the LNURL provider key, amount, description hash, optional LNURL and the preimage when present. Expired historical invoices are accepted as receipts; receipts that cannot be verified do not contribute to the counts. The final trust in the payment claim remains the one the protocol places in the LNURL provider.

The pool policy limits public connections to the relays you select (at most 32 in total). Your NIP-65 list is applied at sign-in; suggestions found in events and contacts' lists do not expand the connections. Propagation depends on shared relays and is not guaranteed towards servers that are not selected. Counts represent the events received from the consulted relays, not global totals. Deletions are also fetched for events that are already loaded.

Communities use the public NIP-72 format for compatibility with existing clients; the standard is currently marked `unrecommended`, and this is not an implementation of NIP-29 groups. Approvals are re-evaluated against the moderators of the current community version. Memberships may keep pre-existing private items, but the membership editor manages only the public ones.

Discovery initially loads up to 60 articles, polls or communities; the "Load more" button pages the results. Comments, votes, proposals and approvals are paginated per relay with deduplication and handling of equal timestamps. Unavailable relays or server limits can still make history partial. One vote per key is not the same as one verified person: no advanced anti-Sybil filters are implemented.

Live streams are out of scope by request. Further extensions such as private groups and encrypted attachments remain. The automated verification covers the build and protocol/DOM tests with simulated services. The matrix of tests with real browsers, accounts and relays is in [TESTING.md](TESTING.md); those tests still have to be run before deployment. The PWA shell is verified with a simulated service worker. Visual rendering and navigation flows are also verified in Chromium; installing and updating the PWA on real devices remains to be tried.

Protocols: [Blossom](https://github.com/hzrd149/blossom/tree/master/buds), [NIP-57](https://github.com/nostr-protocol/nips/blob/master/57.md), [NIP-65](https://github.com/nostr-protocol/nips/blob/master/65.md).

## Untrusted content

The regression from [Primal report #253](https://github.com/PrimalHQ/primal-web-app/issues/253#issuecomment-7577217804) is covered by an inert fixture and tests on text and Markdown. The renderer validates complete URLs, disables HTML and embeds, sanitises Markdown and requires no signatures or payments while reading. The build adds a CSP that blocks inline scripts, eval, frames and objects. See [SECURITY.md](SECURITY.md).

## References and structure

Logo, palette, fonts and the Orbit reference: [OUTKAST Android](https://github.com/Lwb89dev/outkast), revision consulted `e6b424defcd278d421127296ead0962d217ff78a`. The original licence notice is in `notices/outkast-android-LICENSE.txt`; Geist and Space Grotesk (SIL OFL 1.1) keep their licences in `public/fonts/LICENSE.txt`. The [Lucide](https://github.com/lucide-icons/lucide) icons are distributed under the ISC licence. Unicode emoji data is redistributed under Unicode License v3 (`public/notices/UNICODE-LICENSE.txt`). The audio player uses [wavesurfer.js](https://github.com/katspaugh/wavesurfer.js) under the BSD 3-Clause licence (`public/notices/wavesurfer-LICENSE.txt`). The OUTKAST mascot is original artwork, with the AI design master retained in `notices/outkast-mascot/`.

[Jumble](https://github.com/CodyTseng/jumble) is the reference for per-relay browsing, service organisation and functional coverage. Its code was not copied. See [ARCHITECTURE.md](ARCHITECTURE.md). The settings, messages and notification patterns were studied from [Nostrich](https://github.com/nostrichOS/nostrich-client) (MIT) and rewritten from scratch; see [docs/NOSTRICH_UX_ANALYSIS.md](docs/NOSTRICH_UX_ANALYSIS.md).

The feed polish, the distinction between trust and PoW and the handling of trends draw on [Firewisp](https://github.com/mptfire/firewisp-web), revision consulted `587a3b4e0cf0158f742be0c5a33832f9037833fa`, and its [public interface](https://firewisp.de/). OUTKAST's ranking stays local to the selected relays; it uses neither the Primal cache nor a dedicated Firewisp relay.

## Optimisation and security review

Per-frame rendering, retained cards, interaction indexes, incremental translations and WOFF2 fonts reduce the browser's work. Interface text is 17 px (stepping up on very wide screens) and note text is 22 px on desktop screens and 20 px on phones, adjustable in Settings → Appearance; actions wrap onto several lines on phones.

A note body opens with a click or the keyboard: context, the selected note and nested replies, including legacy events without a root. The composer replies to the selected note and going back keeps the feed position.

Automatic zap-receipt verification requires consent, because requests to those servers reveal the IP address; the single note's zaps can be verified from its More menu. Profile pictures and note images load by default and can be switched off in Settings → Privacy, with the same IP caveat shown next to the switch. An unverified total is never presented as a payment received.

Before/after measurements, resource budgets, checks and remaining limits are in [PERFORMANCE-SECURITY.md](PERFORMANCE-SECURITY.md). The [Nginx](deploy/nginx.conf) template serves static files only and can be tested locally; TLS and network DDoS mitigation remain part of the later deployment.
