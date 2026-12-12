# OUTKAST profiles, feeds, languages and polish

Request: implement every item while keeping a static client, no OUTKAST relay, no Google service, no nsec sign-in and no live streams.

- [x] HTTPS avatars in posts, fallback and image protections.
- [x] Immediate names with a verified public cache and batched metadata requests; no waiting for the relay directory.
- [x] Profiles with following and follower counts, lists, and declared coverage limits.
- [x] Profile card on hover, keyboard focus and touch: follow, DM, block and mute kept distinct.
- [x] Home ranked by relevance, chronological Following, friends of friends and Trending.
- [x] Web of trust on by default, per-identity graphs, threshold and loading status; no silent widening.
- [x] Anti-spam and verified NIP-13 proof of work; cancellable mining in a Web Worker before signing.
- [x] Personal NIP-65 relay list, as confirmed after the clarification about the NIP-08 reference; few connections, diagnostics and no automatic expansion to other people's outboxes.
- [x] Verification of the initial relays; no promise of global propagation.
- [x] UI in the 24 official EU languages plus Chinese, Japanese and Russian; browser detection, per-identity choice, local catalogs and verified coverage.
- [x] Translucency, light spots and JavaScript animations with reduced motion and always-accessible controls.
- [x] Local sounds for likes, confirmed zaps and published notes, with a volume/mute control.
- [x] Security, unit and browser tests, including caches, WoT, ranking, block/DM, languages, PoW and motion.

## Verified references

Firewisp: `https://github.com/mptfire/firewisp-web` and `https://firewisp.de/`. Its trending discovery also uses a Primal cache and a dedicated relay: OUTKAST computes the ranking from verified events on the chosen relays and states the coverage. No invented global ranking.

NIP-08 handles mentions and is deprecated in favour of NIP-27. The relay list is NIP-65, kind 10002. Proof of work for notes is NIP-13. WoT and PoW are complementary filters and do not guarantee the absence of spam.

## Verification result

Snapshot taken when the items above were first implemented (11 December 2026), before the Underground Glass redesign: every item implemented. The build completed, 65 protocol/DOM tests and 14 Chromium tests passed; the latter include a real PoW Worker, avatars, profile actions, counts, blocking, languages and offline installation. The fixture images and signers are simulated; no real event or payment was sent. Current test counts are in [TESTING.md](TESTING.md).

The three initial relays were probed read-only. Followers and trends report the coverage received, not global totals. The 27 catalogs have verified message and placeholder coverage; the automatically generated longer texts still need native-speaker review before production. Tests with real accounts and wallets remain in the `TESTING.md` matrix. No deployment.

## Optimisation and hardening

- [x] Repeatable before/after load test, batched rendering and indexed interactions.
- [x] Larger typography and button layout verified down to 320 px.
- [x] Click/keyboard on the note, context and reply tree, including legacy references.
- [x] Budgets for frames, queues, events, caches and external requests; signature verification kept.
- [x] Consent for automatic zap verification, redirect control and handling of oversized responses. (Profile pictures and note images were later made load-by-default with a Privacy switch; see [docs/UI_UX_REDESIGN_REPORT.md](docs/UI_UX_REDESIGN_REPORT.md).)
- [x] Static Nginx template, headers and HTTP limits, tested locally without deployment.

Measurements and remaining limits: `PERFORMANCE-SECURITY.md`. Provider-level volumetric defences and server configuration remain to be done at deployment.
