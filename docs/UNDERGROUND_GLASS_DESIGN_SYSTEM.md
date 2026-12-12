# Underground Glass — the OUTKAST design system

Smoked glass, a single energy colour (the ember), text that reads without effort. The system lives in `src/styles/` (six stylesheets, no framework) and in the `src/ui/` modules. This document describes what is in the code, not an intention.

## 1. Principles

1. **Content is open, chrome is glass.** Notes sit directly on the background, separated by a thin line (L1). Only what *floats* above the content — the navigation rail, Orbit, menus, the composer — gets a panel (L2–L4).
2. **One accent.** The ember `#FF6338` shows *where you are* and *what you can do*: the active item, the tab indicator, the primary action, links. Never decoration.
3. **Glass degrades.** Every translucent level has an opaque equivalent (`--e2-solid`, `--e3-solid`). With reduced transparency, `prefers-reduced-transparency` or no `backdrop-filter`, legibility does not change.
4. **Real data or nothing.** Orbit shows no placeholders: hashtags, active people, relays and counters come from the local store. If there is nothing to say, the section does not appear.
5. **No key in view.** Identities are shown by name. Keys are copied with a button, not read.

## 2. Tokens

Every component uses only the *semantic* tokens of `tokens.css` (no `--ember-*` and no literal colours in components).

### Typography

| Role | Font | Notes |
| --- | --- | --- |
| UI and body | **Geist** variable (100–900) | self-hosted, WOFF2 split by `unicode-range`: latin, latin-ext, cyrillic, cyrillic-ext |
| Titles and numbers | **Space Grotesk** variable (300–700) | latin and latin-ext |

Interface sizes are rem-based on a 17 px root (18 px from 1920 px wide, 20 px from 2560 px): `--fs-xs` ≈ 14 px · `--fs-sm` ≈ 15 px · `--fs-base` 17 px · `--fs-title` ≈ 25 px. `--fs-note` is the note text in real pixels, independent of the interface scale: 22 px on desktop screens (from 900 px wide) and 20 px on phones by default ("Normal"), or a fixed 16 / 20 / 28 / 32 px chosen in Settings → Appearance. The author name and metadata in a note grow with it and never drop below the interface sizes. Note line height `1.6`. Greek, CJK, Arabic and others fall back to the system font (see limits). OFL-1.1 licence in `public/fonts/LICENSE.txt`; total weight ≈ 132 KiB.

### Colour (dark theme, default)

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#090a0b` | L0, application background |
| `--surface`, `--surface-2` | `#17191c`, `#1f2226` | fields, inner boxes |
| `--text` / `--text-2` / `--muted` | `#f2f1ee` / `#a6a7ac` / `#8b8f97` | primary text, secondary, smallest readable |
| `--text-3` | `#777b82` | **decorative only** (below AA on glass) |
| `--ember` | `#ff6338` | fills, indicators |
| `--ember-text` | `#ff916b` | ember as readable text |
| `--on-ember` | `#1a0a05` | text on an ember fill (≥ 6:1) |
| `--success`, `--warning`, `--danger` | `#65c995`, `#f2c14e`, `#ff8a80` | status |

The light theme rewrites the same tokens (`--ember-text: #b8381a`, `--muted: #6b675f`, …) and the OLED theme takes `--bg` to pure black with flatter surfaces. `prefers-contrast: more` increases borders and secondary text.

### Elevation (five levels)

| Level | What | Tokens |
| --- | --- | --- |
| L0 | background, with three ember lights and grain | `--bg`, `--light-1..3` |
| L1 | reading surface, open, without a box | `--e1: transparent` |
| L2 | rail, Orbit, sticky header | `--e2` (glass) / `--e2-solid`, `--glass-blur: 22px`, `--shadow-2` |
| L3 | menus, pill composer, hover card, palette | `--e3` / `--e3-solid`, `--shadow-3` |
| L4 | modals and lightbox | opaque `--e4`, `--shadow-4`, `--scrim` |

The lit edge (`--edge-lit`) is the only "light" effect on panels. The glow behind the rail follows the active destination (`--nav-glow-y`, registered with `@property` so it can slide).

### Shape, space, layout

Radii `10 / 14 / 22 / 28 / pill`. Spacing scale `4 · 8 · 12 · 16 · 24 · 32`. Minimum touch target `--tap: 44px` (verified by the e2e on mobile). Rail `244px` (76px collapsed), main column `760px`, Orbit `322px`; at ≥ 1760px `256 / 800 / 344`, and at ≥ 2200px a third step.

### Motion

`--dur-now 100 · --dur-fast 150 · --dur-menu 210 · --dur-layout 260 ms`, easing `cubic-bezier(.2,.8,.2,1)` on entry. Only `transform` and `opacity` are animated (plus `grid-template-rows` for collapsing panels). Menu animations are declared only on `details[open]`: a closed `<details>` is not rendered, and an animation declared on it never advances (it caused one pending animation per note). `prefers-reduced-motion` and the "Reduced motion" setting zero out durations and slides; the e2e checks that the JavaScript animations are disabled.

## 3. Themes and appearance settings

`dark` (default) · `light` · `oled` · `system`. In addition: density (comfortable/compact), rail (auto/expanded/collapsed), Orbit (on/off), motion, effects, transparency. They are stored in `localStorage` with the `outkast-ui-` prefix, **never** synced and never tied to the identity. `public/theme-init.js` — a classic, blocking script of about thirty lines — applies them before the first paint, so there is no dark flash on the light theme. The file is same-origin, hence compatible with `script-src 'self'`.

## 4. Anatomy

```
┌ Rail (L2, collapsible) ─┐ ┌ Main column (L1) ────────────────────┐ ┌ Orbit (L2, hideable) ──────┐
│ logo · destinations     │ │ Translucent sticky header + tabs     │ │ search · hashtags · people │
│ "Write a note"          │ │   with an animated indicator         │ │ network · relays           │
│ account + theme         │ │ Pill composer (L3)                   │ │ (contextual to the page)   │
└─────────────────────────┘ │ Notes in an open feed                │ └────────────────────────────┘
                            └──────────────────────────────────────┘
```

- **Rail** (`src/ui/shell.js`): Home, Following, Discover, Notifications (badge), Messages, Saved, My profile and "More" (Articles, Communities, Lightning, Relays, Settings). Below 900 px it becomes a dock (Home, Discover, Notifications, Messages and a menu for the rest); below 1200 px the rail collapses and Orbit retreats into a sheet that the header can open (`.orbit-sheet`).
- **Header**: title, login/identity action (with the name, never the key), tabs with a sliding indicator. On mobile the tabs fade at the edges to show they scroll.
- **Orbit** (`src/ui/orbit.js`): context per page — conversation and active people in the feed, participants in threads, network and relays always. People appear only when the profile is known (otherwise "Nostr user" would flash for a moment).
- **Palette** (`src/ui/palette.js`, `Ctrl/Cmd+K`): pages, people, hashtags and notes already in the store; a last row "Search Nostr: …". It is a `role="combobox"` with a `listbox`, and returns focus to the element that opened it. While typing it **makes no network request**.
- **Lightbox** (`src/ui/lightbox.js`): a gallery with arrows, `Esc`, restored focus; it filters out non-public URLs.
- **Composer**: a glass pill with an ember "+" that expands into an editor, with attachments, a "NSFW or sensitive content" flag and a saved draft.
- **Notes**: avatar, name (+ customisable NIP-05 badge), `@name · time`, text with sanitised Markdown, a media gallery, actions (reply, like, zap, repost, save). Sensitive notes are blurred and inert until revealed.
- **Settings**: tabs for Appearance, Filters, Preferences, Relays and media, Privacy, Account, Console. The NIP-05 badge (Appearance) has a live preview; the Privacy tab decides whether avatars and note images load.

## 5. Accessibility (WCAG 2.2 AA)

- Contrast: `--text`, `--text-2` and `--muted` ≥ 4.5:1 on L0–L3 in every theme; only `--text-3` is below the threshold and is reserved for decorative elements. Text over the ember uses `--on-ember`.
- Visible focus everywhere (a 2 px ember ring with a 2 px offset, darker on the light theme), full keyboard navigation, no traps; dialogs return focus.
- Roles: `role="search"` on the search form, `radiogroup` for segmented choices, `combobox/listbox` in the palette, `aria-pressed` on filters, `aria-label` on buttons that only have an icon (on mobile too).
- Axe (`wcag2a`, `wcag2aa`, `wcag21aa`) in the e2e tests: zero violations on the main pages.
- Text zoom from Settings without moving the navigation; the layout holds from 320 to 2560 px without horizontal scrolling (verified at 320/360/390/768/1024/1440/2560).
- Motion, transparency and contrast follow the system preferences and have a dedicated control.
- Known limit: no test with a real screen reader was run; WCAG 2.2 AA conformance is therefore *verified automatically* and by inspection, not certified.

## 6. Security of the presentation layer

- CSP (generated by `scripts/build.mjs`): `script-src 'self'`, `style-src 'self'` — no inline `style=`; dynamic values (badge colours, the tab indicator) go through `el.style.setProperty` (CSSOM). The e2e visits every page and tab and counts CSP violations: zero.
- Note content never enters the DOM as unsanitised HTML: DOMPurify with an attribute whitelist (`ALLOW_DATA_ATTR: false`), markdown-it with `html: false`. Names, bios and profile fields go through `escapeHtml`.
- Displayed names are stripped of bidi, zero-width and filler characters (`cleanName`), so a hostile profile cannot reverse text or imitate another name.
- Previews in notifications are plain text (`plainPreview`), with keys replaced by `@name` and URLs reduced to the domain.

## 7. How to extend

- New colour or surface: add the token in `tokens.css` for **all** themes (dark, light, OLED, reduced transparency) and use only that in the component.
- New animation: use the `--dur-*` tokens, stick to `transform`/`opacity`, declare it on an element that is actually rendered, and provide the `prefers-reduced-motion` branch.
- New string: write it in Italian in the template, then `node scripts/extract-ui.mjs && node scripts/sync-locales.mjs`; the parity test blocks incomplete catalogs.
- After every change: `npm test` and `npx playwright test`, then `node scripts/stress-check.mjs` (hostile content, overflow, keys in view) and `node scripts/visual-capture.mjs` to regenerate `docs/screenshots/after/`.
