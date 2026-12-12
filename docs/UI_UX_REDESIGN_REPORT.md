# Redesign report — Project Underground Glass

Developed on branch `feat/underground-glass-redesign` (starting point: branch `baseline-codex-snapshot`). It was merged into `main` on 12 December 2026 (see [section 9](#9-integration-into-main)). No deployment, and no call to external services beyond the relays the user has already configured.

Related documents: [design system](UNDERGROUND_GLASS_DESIGN_SYSTEM.md) · [Nostrich analysis](NOSTRICH_UX_ANALYSIS.md) · [Codex handoff](CODEX_FUNCTIONAL_HANDOFF.md) · screenshots in `docs/screenshots/before` (32) and `docs/screenshots/after` (52).

## 1. What changed

**Identity and system** — `src/styles/` rewritten as six stylesheets (tokens, base, shell, feed, social, pages): smoked glass, ember `#FF6338`, five elevation levels each with an opaque equivalent, self-hosted Geist + Space Grotesk, dark/light/OLED/system themes, adjustable density, motion and transparency. The theme is applied before the first paint (`public/theme-init.js`).

**Shell** — a collapsible floating rail, a translucent sticky header with an animated tab indicator, a mobile dock, a contextual **Orbit** with real data (hashtags, active people, thread participants, relays), and Orbit can be hidden.

**Feed and notes** — an open editorial feed, a pill composer, notes with avatars, a customisable NIP-05 badge, galleries and a **lightbox**, quotes, blurred and inert sensitive content, and threads with a visual guide.

**Pages** — stable notifications (filter chips, per-type icons, whole row clickable), Nostrich-style messages (avatar + last message), articles with Following/Web of trust/Global (Following first), "subreddit-style" communities, a profile with every field, advanced search with a restyled panel, relays with connection status, and settings in seven tabs.

**Global search** — a `Ctrl/Cmd+K` palette with local results and recents, and no network request while typing.

## 2. The 13 functional points

| # | Request | Status | How it is verified |
| --- | --- | --- | --- |
| 1 | Notifications do not "dance" on open | Done | e2e: rows stay still while a new notification arrives (zero-height pill) |
| 2 | No npub ever in view, not even at login | Done, including the zap dialog (it showed the key: fixed) | e2e on feed, notifications, profile, inbox, login and zap; `stress-check` at six widths |
| 3 | Remove "Open profile" from the avatar hover | Done | e2e |
| 4 | Profile pictures in feeds and profiles | Done (on by default; Privacy → switch) | e2e |
| 5 | Automatic Blossom media; sensitive blurred | Done, with a "Load note images" switch | e2e + unit (off → links) |
| 6 | Inbox from Messages with avatar and preview (NIP-17) | Done | e2e |
| 7 | Twitter-style advanced search | Codex's engine (its own unit tests), panel restyled by the redesign | unit; there is no e2e dedicated to every operator |
| 8 | Articles Following / WoT / Global | Done | e2e |
| 9 | Remove the Polls button, polls in the feed | Done | e2e |
| 10 | Communities like a subreddit | Done | e2e + screenshot |
| 11 | Complete profile | Done, also with hostile fields | e2e + `stress-check` |
| 12 | Settings with every Nostrich item | Done for the applicable items (see the [analysis](NOSTRICH_UX_ANALYSIS.md)) | e2e: the CSP test visits every tab; reload and persistence tested for the badge |
| 13 | Customisable NIP-05 badge | Done, persists after reload | e2e |

Integration points left by Codex and now wired: `includeNotification()` in the notification policy; `messagesPage.reset()` when the identity changes; the amount and presets of `zapDefaults()` in the zap dialog; `preferredMediaServer()` in the composer; bookmark visibility (local/private/public) through `bookmark-manager`.

## 3. Accessibility

- Axe (`wcag2a/aa`, `wcag21aa`) in the e2e tests: zero violations. It found one real issue (`button-name` on the remote signer button on mobile), fixed with an `aria-label`.
- Visible focus, full keyboard use, correct roles on the palette, filters and segmented groups; dialogs return focus.
- No horizontal scrolling from 320 to 2560 px (`stress-check`, e2e at 320/390/768/1024/1200). A test also caught a last-minute regression: the new relay list overflowed by 23 px at 320 px; fixed.
- A test with a real screen reader was **not** done: WCAG 2.2 AA conformance is verified automatically and by eye, not certified.

## 4. Performance (measured, not estimated)

`e2e/performance.spec.js` benchmark: 160 notes delivered in a burst, CPU throttled 4×, Chromium. Three runs per side.

| | Before (Codex baseline) | After |
| --- | --- | --- |
| DOM mutations in the feed | 352 · 360 · 356 | **282 · 278 · 286** (≈ −20 %) |
| Blocking time (ms) | 83 · 56 · 53 | 87 · 108 · 142 |
| Longest task (ms) | 72 · 64 · 66 | 74 · 75 · 88 |
| Longest frame (ms) | 250 · 267 · 250 | 267 · 283 · 300 |

An honest reading: the feed updates less DOM, but the long tasks are **slightly worse** (about 10–30 ms on the longest, and more blocking time), consistent with a page that has richer styles and markup per note. The test thresholds (< 1600 mutations, < 1000 ms) are met with a wide margin. No Lighthouse/CLS/INP measurement was taken on a real device.

Build size (uncompressed / gzip):

| | Before | After |
| --- | --- | --- |
| CSS | 35 KiB / 8 KiB | 83 KiB / 16 KiB |
| Main JavaScript | 546 KiB / 192 KiB | 622 KiB / 216 KiB |
| Fonts | 572 KiB (Ubuntu Sans) | 132 KiB (Geist + Space Grotesk, subsetted) |

The growth in CSS and JS is real (palette, lightbox, Orbit, settings, new themes). The saving on fonts offsets part of it, and is larger for people who only use Latin because the browser downloads only the subsets it needs.

(These sizes were measured on the redesign branch alone. After it was merged with the lazy-loading work from `main`, the initial JavaScript is 466 kB / 158 kB gzip, because the social pages and the remote signer are split out of the entry chunk; see [PERFORMANCE-SECURITY.md](../PERFORMANCE-SECURITY.md).)

A performance fix found during testing: menu animations were declared on closed `<details>`, which are not rendered, and created one pending animation per note (and made the tests hang). They are now limited to `details[open]`.

## 5. Security: what was looked for and what turned up

The search was done from several angles: hostile content in the feed and in profiles, visual spoofing, network leaks, CSP, DOM privileges, state shared between identities, money flows.

**Problems found and fixed**

1. *Name spoofing with bidi, zero-width and filler characters* → `cleanName()` removes them (keeping U+200D for composite emoji); fallback "Nostr user". Unit test.
2. *The palette resolved NIP-05 on every keystroke*, revealing half-typed domains to third parties → removed: no request while typing; a test checks it.
3. *Lightbox with unvalidated URLs* → it filters out everything that is not a public network URL (`publicNetworkUrl`).
4. *Zap dialog showing the key in clear* → it now shows the recipient's name.
5. *Very tall sensitive blocks* → height-limited (`max-height: min(60vh, 360px)`), so hostile content cannot monopolise the page.
6. *Theme flash and inline script* → an external same-origin classic script, compatible with the CSP.
7. *Notification previews with keys or markup* → plain text only (`plainPreview`).
8. *Private bookmarks* → the new default visibility goes through `bookmark-manager`: private mode encrypts with NIP-44 and does not publish in clear; the e2e checks that the event does not contain the id in its tags.

**Verified without finding defects**: no `innerHTML` with unsanitised user content in the new components (e2e with the hostile persona `mallory`); zero CSP violations on every page and tab; no request towards `localhost`/private IPs from content; no analytics, CDN or external fonts; no custodial wallet.

**Residual limits (worth knowing)**

- Avatars and media use native `<img>` (a Codex choice so they also work without CORS): the browser can follow redirects and does not limit bytes, and the image server sees the reader's IP. Mitigation: Settings → Privacy switches for avatars and note images.
- `frame-ancestors` cannot be set with a CSP in `<meta>`: the HTTP header is needed at deployment.
- A name that literally contains "✓ Verified" can resemble the SVG badge; the real badge appears only after NIP-05 verification.
- Keys are not shown, but the "copy identity" button puts the key on the system clipboard, as requested.

## 6. Tests and regressions

At the time of the report:

- Unit (`npm test`, build included): **72/72**, including the 27-language catalog parity test and the new ones in `tests/redesign.test.js`.
- Playwright e2e: **29/29** in Chromium. `e2e/redesign.spec.js` covers: no key in view, inert hostile content, stable notifications, palette, lightbox, sensitive/media, badge, inbox, polls and communities, articles, hover card, pre-paint theme, zero CSP violations, zap dialog, bookmark visibility.
- `scripts/stress-check.mjs`: hostile and long content at 320/390/768/1024/1440/2560 px — "no problems".
- `scripts/visual-capture.mjs`: 52 screenshots (desktop, laptop, tablet, mobile, light, OLED, guest, palette, lightbox, every page and tab).

Later work (persistent sign-in, scheduling, Orbit cards, local relays, the performance merge) added more tests; the current counts are in [TESTING.md](../TESTING.md).

## 7. Codex's work and Claude Code's work

- **Codex** (before it was interrupted): the services (preferences, settings schema, notification policy, bookmark-manager, NIP-17 messaging, advanced search), the content layer (markdown, media, sensitive), remote avatars, the hover card, the NIP-05 badge, the poll card, and the first round of integration in `main.js`.
- **Claude Code**: all of the presentation, the design system, Orbit, palette, lightbox, notifications, settings, communities, relays, the e2e tests, the capture and stress tools, the security work described above, the wiring of the integration points and the media switch.

## 8. Known limits and remaining work

- **Translations**: the new strings exist in Italian and English; the other 25 languages show English until `translate-catalogs.py` is rerun (it needs `ctranslate2` and `torch`, which are not installed here). The parity test passes.
- **Fonts**: Greek, CJK, Arabic, Hebrew, Devanagari and others use the system font.
- A test with a real screen reader and measurements on physical devices were not done.
- The thread's visual guide is acceptable but could be better; "Active voices" in Orbit stays empty when every active person is already followed or their profiles are not yet known.
- `e2e/redesign.spec.js` › "inbox" is intermittent (it waits for gift wraps to be decrypted and sometimes sees only one conversation within its 10 second window); this was observed on the redesign branch before the merge as well.

## 9. Integration into `main`

The redesign was developed in a sibling folder (`outkast.app-glass`) so that Codex's in-flight edits to `outkast.app` were not overwritten. On 12 December 2026 it was merged into this repository as a two-parent merge commit, computed three-way against the snapshot it branched from, so the redesign history is preserved. The conflicts with the performance work that landed on `main` meanwhile were resolved as follows:

- **Fonts**: Geist + Space Grotesk replace Ubuntu Sans; the Ubuntu Sans Latin subsets added by the performance work were removed, and the performance budget now measures `geist-latin.woff2`.
- **Imports**: the `nostr-tools` subpath imports from the performance work were kept and also applied to code the redesign added (palette, plain preview, composer, drafts, remote signer).
- **Remote signer**: it stays lazy-loaded, and the redesign's persistent session restore goes through the same loader (`ensureRemoteSession()` in `src/app/main.js`).
- **Tests**: avatars load by default, so the test helper only stores an explicit opt-out; the performance specs navigate with `goTo()` because Articles now lives in the rail's "More" menu.
- **Budget**: the initial JavaScript budget was raised to 480 kB / 165 kB gzip to account for the redesign's features.
