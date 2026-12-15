# Nostrich UX analysis and what we did with it

Reference: [nostrichOS/nostrich-client](https://github.com/nostrichOS/nostrich-client), licence **MIT**, commit `d696d78` (3 November 2026), read in a temporary copy outside the OUTKAST repository. Nostrich is a Next.js/React app organised as a monorepo (`apps/web`, `packages/*`); OUTKAST is vanilla JavaScript with Vite. The stacks differ, so **no code was copied**: every pattern was rewritten from scratch from the observed behaviour. The MIT licence would still allow reusing code with attribution; it was not needed here.

Legend: **Adopted** = same behaviour · **Adapted** = same idea, different form · **Rejected** = not consistent with OUTKAST.

## App structure

| Pattern in Nostrich (component) | Outcome | In OUTKAST |
| --- | --- | --- |
| Left rail + central column + right rail (`LeftRail`, `RightRail`) | Adapted | A collapsible floating glass rail, an open editorial column, and a contextual, hideable **Orbit**. Orbit shows only real data from the local store |
| Mobile drawer (`MobileDrawer`) | Adapted | A four-item dock plus a menu, and an Orbit sheet that the header can open |
| Search with `RecentSearches` and `SearchScreen` | Adopted | A `Ctrl/Cmd+K` palette with local recent searches (10), local results for pages, people, hashtags and notes, and an exit to search on Nostr. No network request while typing |
| `ProfileHoverCard` | Adapted | A hover card with Follow / Message / Mute / Block. Clicking the avatar opens the profile, so "Open profile" was removed |
| `MediaLightbox` | Adopted | A lightbox with arrows, `Esc` and restored focus; non-public URLs are discarded |
| `MediaGateNotice` (the reason an attachment was refused, shown where it is attached) | Adapted | Upload errors stay next to the composer. For reading, other people's images load on their own (a brief requirement); whoever prefers the opposite has the switch in Settings → Privacy. Notes marked sensitive stay blurred until revealed |

## Messages (NIP-17)

`ChatScreen` opens the inbox straight from the menu entry, with All / Unread filters, separate requests and an unread counter. Every row has an avatar, a name and the last message.

- **Adopted**: the inbox opens immediately from the Messages entry; a row with avatar, name, last-message preview, time and an unread dot; requests from strangers kept separate.
- **Adapted**: previews are sanitised plain text (`plainPreview`); keys become `@name`.
- **Technical note**: gift wraps (kind 1059) have randomised timestamps and decryption takes 1–3 seconds: the list fills in progressively, and the capture tests wait for it.

## Notifications

`NotificationsScreen` has filters and an optional grouping (`useGroupNotifications`).

- **Adopted**: filters by type, "mark all as read", grouping controlled by a preference, a fully clickable row.
- **Added by us**: new notifications do not remount the list. They arrive behind a pill in a zero-height sticky anchor, so they **move nothing** (this was the "notifications dance" defect). An e2e test measures that the position of the rows does not change.
- **Respected**: `includeNotification()` applies the preference about replies in threads where you are mentioned.

## Advanced search

`AdvancedSearch` offers a panel with a time range (`1h/24h/7d/30d`), ordering and types.

- **Adapted**: OUTKAST's engine (`services/advanced-search.js`) is broader: phrases, negations, parentheses, AND/OR, authors, dates, media types, engagement thresholds, public lists, declared geotags, clients. The full expression is applied locally to the relay candidates; an unknown operator produces an error instead of being ignored. The panel was redesigned (`details.advanced-search`) in the same look as the rest.
- **Rejected**: global counts and inferred geolocation: results are limited to the chosen relays and the pages received, and the interface says so.

## Settings

`SettingsScreen` / `SettingsPanel` group Appearance and Preferences, with custom colours and a gradient for the badge, media server settings (`MediaServerSettings`), relays (`RelaySettings`), developer tools (`DevToolsTab`) and account deletion.

- **Adopted**: a customisable verified badge (colour, gradient, preview, reset); preferences for default zaps, preferred media server and visibility of new bookmarks; a relay panel with status.
- **Adapted**: tabs Appearance · Filters · Preferences · Relays and media · Privacy · Account · Console. Bookmark visibility (local / private / public) uses `bookmark-manager.js`: the private mode encrypts with NIP-44 to your own key and **never publishes** a private list in clear.
- **Rejected**: any function that requires an account on a server (OUTKAST has no backend); an integrated custodial wallet (forbidden by the brief).

## Profile, articles, communities

- **Profile** (`ProfileScreen`, `ProfileEditor`): every standard field and the extra string fields were adopted; no npub is visible, only a "copy identity" button.
- **Articles** (`ArticleCard`, `ArticleCover`, `article-ranking`): adapted — cover, title, author and time, and three scopes **Following / Web of trust / Global** with Following as the initial one.
- **Communities**: Nostrich has no such section; the "subreddit" form (cover, name, description) is ours, on top of the NIP-72 moderation already present.
- **Polls**: the menu entry was removed; polls stay in the feed with real voting (kind 1018).

## What was NOT ported

- Any React/Next.js dependency, Prisma or server API.
- Nostrich's client-side anti-spam rules (`campaign-domain`, `advertising-reply` in `lib/trust`): they are not part of this redesign's brief and were not evaluated.
- A media reader that asks for consent before loading: the brief asks for the opposite as the default behaviour (see above).

## Follower counts (verified 13 December 2026)

Re-read the public source at commit `d696d78bccb9372836c8713aa5f96039467a7039`:

- [`apps/web/lib/followers.ts`](https://github.com/nostrichOS/nostrich-client/blob/d696d78bccb9372836c8713aa5f96039467a7039/apps/web/lib/followers.ts) uses NIP-45 `COUNT` for kind 3 events tagged with the profile key, with a four-second deadline and one hour of freshness. Its fallback downloads up to 1,000 lists and counts distinct authors.
- [`packages/nostr/src/pool.ts`](https://github.com/nostrichOS/nostrich-client/blob/d696d78bccb9372836c8713aa5f96039467a7039/packages/nostr/src/pool.ts) returns the maximum relay answer, avoiding double counting overlapping relay coverage. There is no separate follower-count HTTP API in this path.
- [`apps/web/lib/profile-cache.ts`](https://github.com/nostrichOS/nostrich-client/blob/d696d78bccb9372836c8713aa5f96039467a7039/apps/web/lib/profile-cache.ts) keeps stats in localStorage, at most 400 profiles and at most 30 days; the stored timestamp determines freshness after reload.

**Adapted**: the same COUNT, maximum, freshness and retention rules, on OUTKAST's selected relay connections. Concurrent requests are shared and a failed refresh retains the previous count. Relay selection changes invalidate the answer. Only count, timestamp, profile key and relay scope are stored; no contact events or follower identities are downloaded to calculate the number. If COUNT is unsupported, the result stays unknown (or keeps its cached value). The manual list fallback was deliberately excluded to satisfy the request to download nothing else. Opening the follower dialog remains a separate explicit request for its verified list.

## Trending notes and sharing (13 December 2026)

Nostrich's [`trending.ts`](https://github.com/nostrichOS/nostrich-client/blob/d696d78bccb9372836c8713aa5f96039467a7039/apps/web/lib/trending.ts) reads `/api/trending`; its worker rebuilds snapshots every five minutes from a configured index (`TRENDING_INDEX_URL`), resolves candidate notes and verifies interactions. It is not a public relay COUNT service. The index URL is deployment configuration rather than a reusable source published by the client.

OUTKAST adopts the mathematical score in [`engagement.ts`](https://github.com/nostrichOS/nostrich-client/blob/d696d78bccb9372836c8713aa5f96039467a7039/packages/nostr/src/engagement.ts): distinct zappers ×3, reposts ×2, quotes another ×1, replies ×2, reactions ×1, plus at most seven sats-threshold points after two distinct verified payers. The existing NIP-05 verification cache can add five points. [`build.ts`](https://github.com/nostrichOS/nostrich-client/blob/d696d78bccb9372836c8713aa5f96039467a7039/packages/api/src/trending/build.ts) supplies one note per author, stable ties favoring existing rows and 1/4/24-hour periods. OUTKAST uses inclusive periods to retain useful results on a smaller selected-relay sample, and retains its own trust, sensitive-content, spam, block and mute policies. It does not import server-side profile gates, campaign blocklists or unsigned server snapshots. `#q` quotes are fetched separately from `#e` interactions; only already-validated zap receipts influence scoring, preserving the existing opt-in provider verification.

The action bar now has one heart, which opens the reaction picker on hover or activation. Share is the final button; its menu offers an absolute note link or an encrypted forward. Picking a recipient alone does not send anything. The explicit Inoltra action sends a NIP-19 note reference using the existing NIP-17 sender and opens its conversation; references in DMs open locally without media prefetches.

## Follower count correction (15 December 2026)

The GitHub snapshot does not match the deployed site’s counting path. The deployed profile bundle (`/_next/static/chunks/3185-60b5178118a70509.js`) also calls `/api/counts?pubkey=…` and prefers its indexed follower field. A read-only probe for the reported profile returned 1,726 there, while nostr.mom’s COUNT returned 585 with the same five selected relays. OUTKAST now uses that public index through a fixed same-origin proxy, explicitly authorized for public profile keys. It retains COUNT and verified, deduplicated contact-list fallback if the index fails. This supersedes the COUNT-only adaptation above; no public source code was copied.
