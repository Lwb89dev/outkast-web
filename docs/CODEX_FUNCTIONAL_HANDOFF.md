# Codex / Claude coordination — 11 December 2026

> **Status: historical.** This note was written to coordinate two agents working at the same time. The Underground Glass redesign and the 13 functional integration items described below were completed and merged into `main` on 12 December 2026 (see [UI_UX_REDESIGN_REPORT.md](UI_UX_REDESIGN_REPORT.md)). The contracts in this document are still accurate as a description of the service APIs.

Claude has taken charge of the whole Underground Glass redesign: CSS, tokens, markup, shell, feed, thread, media, composer, profiles, notifications, chat, search and settings. Since the 22:52 report, Codex no longer edits those files or runs global formatting. The services and the protocol tests remain Codex's work. No external communication or deployment.

At the time the current folder contained no `.git`: Codex had not created branches, commits or a repository. A copy of the presentation files as they were at the time of coordination was kept in `artifacts/codex-functional-checkpoint-20261211-225208/`. Do not restore it over later work: it is only for comparison.

## Functional changes already integrated before the coordination

- `src/app/main.js`: names in the login, name/reference resolution, note opening, feed with kind 1068, advanced search, notification/chat pages, profile metadata and article filters.
- `src/app/notifications-page.js`: a persistent structure and rows with stable keys; new arrivals are offered with a button, without recreating filters and actions. Grouping is controlled by the preference.
- `src/app/messages-page.js`: NIP-17 loading on entering the page, conversation previews, requests, unread counts, local search, the selected chat and private drafts held in memory only.
- `src/app/social-pages.js`: articles with Following/WoT/Global (Following first), community cards with image, name and description; no change to NIP-72 moderation.
- `src/app/composer.js` and `src/services/drafts.js`: a persistent sensitive flag in the draft and the NIP-36 `content-warning` tag when publishing.
- `src/ui/shell.js`: the Polls destination was removed. Routes and voting remain supported; do not reintroduce the button.
- `src/ui/profile-card.js`: a hover with Follow/DM/Block/Mute, without Open profile; clicking the avatar opens the profile.
- `src/ui/profile.js`: standard metadata and extra string fields; copying the identity with a button, without showing the npub.
- `src/ui/poll-card.js`: a poll in the feed, options and real kind 1018 voting.
- `src/ui/identity.js`: the badge after NIP-05 verification, not after the claim alone. Colours are read from the preferences.
- `src/ui/remote-avatars.js`: native, lazy image loading, also from hosts without CORS, four requests scheduled in parallel. URLs are validated and no-referrer. Unlike the earlier Blob fetch, native loading can follow redirects and does not check the number of bytes: do not document guarantees it does not offer.
- `src/lib/content.js`, `markdown.js`, `sensitive.js`: automatic media (including Blossom hashes and imeta), profile references with names, and sensitive content that must be revealed explicitly.

`style.css` was not modified by Codex for this new round. The new classes need Claude's Underground Glass styling. The build was passing at the time of coordination; the integration had not yet been declared complete or tested in the browser.

## Contracts to wire into the new presentation

### Preferences and settings

- `services/preferences.js`: `getPreferences()`, `loadPreferences(identity)`, `updatePreferences(patch)`, `preferencesRevision()`, `hiddenByPreferences(event)`.
- `services/settings-schema.js`: the schema of the functional Nostrich settings that apply to OUTKAST, actions, a validated setter, default zaps, preferred media server, saved feeds, offline cleanup and counts-only diagnostics.
- Themes, density, transparency, rail and Orbit belong to Claude's visual architecture: no second theme system was created.
- Variables already applied: `--content-size`, `--badge-a`, `--badge-b`; the `data-sensitive` attribute. The renderer may adapt them while keeping the validated values.
- The `outkast-preferences` event after a change. Preferences are per account; the guest account is separate.
- Use `zapDefaults()` for the dialog's amount and presets; `preferredMediaServer()` in the composer.
- Use the saved feeds to populate the advanced search. No feed adds foreign relays.

### Names and identity

`profileName()` never returns an npub: until metadata arrives it uses "Nostr user". Names do not uniquely identify a key: `createPersonResolver()` rejects ambiguous names and accepts NIP-05 or public identities pasted by the user. Identifiers can be copied; they must not appear in labels, in the login or in profiles.

### Advanced search

`compileSearch(query, dependencies)` returns `filters`, `matches(event)`, `needsEngagement`, `order`, `limitedMetadata`. The parser has complexity limits and no eval; it includes phrases, negations, parentheses, AND/OR, authors, dates, media types, engagement, public lists, declared geotags and clients. The Nostr filters are candidates; the local check applies the full expression. Results stay limited to the chosen relays and the pages received. Do not present global counts or inferred geolocation. An unsupported command produces an error and is not ignored.

`lang:` uses declared language tags. A textual `near:` uses declared locations; a radius uses coordinates/geohash, with no geocoder or Google services. Twitter numeric IDs are not Nostr IDs.

### Sensitive content and media

The NIP-36 flag is not an automatic detector: it depends on the author's marking. `nsfw` accepts `blur`, `hide`, `show`. Do not remove the overlay, the accessible semantics and the protection against accidental playback during the redesign. No audio autoplay. URLs are validated before becoming attributes. Never insert user HTML directly.

### Integration points still to verify together

- Wire the whole settings schema into Claude's new screen.
- Apply `includeNotification()` to the notification policy when the preference about mentions in threads changes.
- Clear the chat drafts when the identity changes using `messagesPage.reset()`.
- Wire the new bookmark-visibility defaults without publishing private lists as public.
- Update the translations for the new UI texts once the templates are stable, avoiding two concurrent extractions.
- The old tests with a Polls button, visible npubs and manual media have to be updated to the new requirements, keeping equivalent proof of the real functions.
