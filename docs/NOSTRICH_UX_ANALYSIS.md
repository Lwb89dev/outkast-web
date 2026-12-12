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
