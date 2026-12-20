import "../ui/appearance.js";
import { timeMarkup, startTimeUpdates } from "../ui/time.js";
import { createOrbit } from "../ui/orbit.js";
import { initLightbox } from "../ui/lightbox.js";
import { initAudioBootstrap } from "../ui/audio-bootstrap.js";
import { createPalette } from "../ui/palette.js";
import { pollCard, createFeedPolls } from "../ui/poll-card.js";
import { compileSearch } from "../services/advanced-search.js";
import { mountSearchControls } from "../ui/search-controls.js";
import { createPersonResolver } from "../services/people.js";
import { getPreferences, loadPreferences, peekPreferences, hiddenByPreferences } from "../services/preferences.js";
import { identityLabel, initIdentityBadges, verifiedIdentity, cachedVerifiedIdentity } from "../ui/identity.js";
import { initSensitiveContent } from "../lib/sensitive.js";
import { PROFILE_FIELDS, profileDetails } from "../ui/profile.js";
import { BoundedMap, BoundedSet, NewestEventMap } from "../lib/bounded-collections.js";
import {
  privacyEnabled,
  setPrivacy,
  privacyRevision,
} from "../services/privacy.js";
import {
  initI18n,
  translate,
  getLocale,
} from "../i18n/index.js";
import {
  createProfiles,
  profileName,
  cleanProfile,
} from "../services/profiles.js";
import {
  createTrustGraph,
  createProfileGraph,
  withinWeb,
} from "../services/social-graph.js";
import { rankFeed, spamAssessment } from "../services/feed-policy.js";
import { createFollowerCounts } from "../services/follower-counts.js";
import { indexedFollowers } from "../services/follower-index.js";
import { createFeedGate } from "../services/feed-gate.js";
import {
  boundedPool,
  DEFAULT_RELAYS,
  MAX_RELAYS,
  relaySelection,
  bulkRelays,
} from "../services/relay-policy.js";
import { isLocalRelay, localRelayUrl, publicNetworkUrl } from "../lib/safe-url.js";
import { avatar, createProfileCards } from "../ui/profile-card.js";
import { createFeedback } from "../ui/feedback.js";
import { mineEventLocally } from "../services/mining.js";
import { updateFeed } from "../ui/feed.js";
import { updateNoteReaction } from "../ui/note-reaction.js";
import { guardedWebSocket } from "../services/guarded-socket.js";
import { verifyNostrEvent } from "../lib/event-verification.js";
import { renderShell, noteActions, noteMenu, destinations } from "../ui/shell.js";
import { createInterface, pageSkipScroll } from "../ui/interface.js";
import { icon, labelButton } from "../ui/icons.js";
import { createPublisher } from "../services/publisher.js";
import { createRelayAccess } from "../services/relay-access.js";
import { createPager } from "../services/pager.js";
import { includeNotification } from "../services/notification-policy.js";
import { createBookmarkManager } from "../services/bookmark-manager.js";
import { PROFILE_TABS, articleSummary, belongsToProfileTab, isProfileTab, isReply, latestArticles, repostTarget } from "../lib/profile-tabs.js";
import { createNotificationState } from "../services/notification-state.js";
import { createZapValidator } from "../services/zap-receipts.js";
import { createProfileDiscovery } from "../services/profile-discovery.js";
import {
  createEventStore,
  createDeletionWatcher,
} from "../services/event-store.js";
import {
  createThreadLoader,
  threadLayout,
  parentId,
} from "../services/thread.js";
import { notificationTarget } from "../lib/notification-target.js";
import { createLazySocialPages } from "./lazy-social-pages.js";
import { guardSigner } from "../services/signer.js";
import { loadSession, saveSession, clearSession, suspendSession, loadAccounts, forgetAccount, MAX_ACCOUNTS } from "../services/session-store.js";
import { createNoteStats } from "../services/note-stats.js";
import { inspectInvoice } from "../services/invoices.js";
import {
  createRelayDirectory,
  secureRelay,
} from "../services/relay-directory.js";
import { createComposer } from "./composer.js";
import { createScheduledNotes, dueEvent, pollEnded } from "../services/scheduled-notes.js";
import { TRENDING_WINDOWS } from "../services/trending.js";
import { createOrbitPulse } from "../services/orbit-pulse.js";
import { parseRoute, routeHash } from "../lib/routes.js";
import { SimplePool } from "nostr-tools/pool";
import * as nip19 from "nostr-tools/nip19";
import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
import "../../style.css";
import { renderText, configureContent, quotedIds } from "../lib/content.js";
import { mergePublicList } from "../lib/lists.js";
import { createMessaging } from "../services/messaging.js";
import { createNwc } from "../services/nwc.js";
function storedArray(key, fallback = []) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return Array.isArray(value)
      ? value.filter((v) => typeof v === "string")
      : fallback;
  } catch {
    return fallback;
  }
}
const defaults = DEFAULT_RELAYS;
// Relays on this machine (`ws://localhost…`) are the person's own explicit choice. They live in their own
// allow-list, are never published (NIP-65, zap requests, polls, communities) and are the only `ws://`
// addresses the pool will ever accept (see relaySelection and the CSP).
const LOCAL_RELAYS_KEY = "outkast-local-relays";
let localRelays = [...new Set(storedArray(LOCAL_RELAYS_KEY).map(localRelayUrl).filter(Boolean))].slice(0, MAX_RELAYS);
const saveLocalRelays = () => localStorage.setItem(LOCAL_RELAYS_KEY, JSON.stringify(localRelays));
let relays = relaySelection([...storedArray("outkast-relays", defaults), ...localRelays], { local: localRelays });
if (!relays.length) relays = [...defaults];
// What is remembered as "my relays": the public ones; local ones are kept separately.
const publicRelays = () => relays.filter((u) => !isLocalRelay(u));
let blocked = new Set(),
  wotEnabled = true,
  followingReplies = false,
  userPickedFeed = false,
  wotMinimum = 1,
  incomingPow = 0,
  outgoingPow = 12;
let miningController;
const feedback = createFeedback();
let follows = new Set(),
  muted = new Set(
    storedArray("outkast-muted:guest", storedArray("outkast-muted")),
  );
let savedRefs = new Set(storedArray("outkast-saved-refs:guest")),
  privateSavedRefs = new Set();
const savedContents = new Map();
// Things the person removed here; an import from another app does not bring them back.
let dismissedSaved = new Set(storedArray("outkast-saved-dismissed:guest"));
let savedImportAt = 0,
  savedImporting = false;
// The open profile: which tab, the notes the person reposted (original id → when), their articles.
let profileTab = "notes",
  profileRelays = [],
  profileSubFamily = "";
const profileReposts = new Map(),
  profileArticles = new Map();
let privateMuted = new Set(),
  privateBookmarks = new Set();
let contactsReady = false,
  contactTags = [],
  contactContent = "",
  followingSub = null,
  profileSub = null,
  profileKey = null,
  searchTerm = "",
  bookmarks = new Set(
    storedArray("outkast-bookmarks:guest", storedArray("outkast-bookmarks")),
  ),
  threadId = null,
  threadSub = null;
const rawPool = new SimplePool({
  enableReconnect: true,
  verifyEvent: verifyNostrEvent,
  websocketImplementation: guardedWebSocket(),
});
const pool = boundedPool(rawPool, relays, { getLocal: () => localRelays });
// Inbox lists name their own relays, independently of the public feed selection.
// Share the verified transport and AUTH policy, while keeping feed routing restricted.
const messagingPool = boundedPool(rawPool, [], { configuredOnly: false });
const store = createEventStore();
const deletionWatcher = createDeletionWatcher({
  pool,
  getRelays: () => relays,
  store,
});
pool.trackRelays = true;
let feedRelay = "",
  globalSub = null;
const profileDiscovery = createProfileDiscovery({
  pool,
  getRelays: () => relays,
});
const directory = createRelayDirectory({
  pool,
  getRelays: () => relays,
  configuredOnly: true,
});
let followingGeneration = 0;
const nwc = createNwc(
  new SimplePool({
    verifyEvent: verifyNostrEvent,
    websocketImplementation: guardedWebSocket(),
  }),
);
let signerEpoch = 0;
let signer = null,
  remoteAuth = () => {};
let remoteSession = null, remoteLoginLoading = false;
function getSigner() {
  return signer || window.nostr;
}
let pubkey = null,
  notes = new Map(),
  profiles,
  selected = "global";
const profileCache = createProfiles({
  pool,
  getRelays: () => relays,
  onChange: profileChanged,
});
profiles = profileCache.profiles;
// Quoted notes: resolved from what we already hold; missing ones stream in from configured relays first,
// then fall back to validated public wss:// hints (nevent / q tag) and default public relays when needed.
const askedQuotes = new BoundedSet(1000), pendingQuotes = new Set(), quoteHints = new BoundedMap(1000);
const NON_QUOTABLE_EVENT_KINDS = new Set([0, 3, 5, 7, 9735]);
let quoteTimer = null;
function rememberQuoteHints(id, hints) {
  if (!hints) return;
  const entry = quoteHints.get(id) || { relays: new Set(), author: "" };
  for (const url of hints.relays || []) {
    const safe = secureRelay(url);
    if (safe) entry.relays.add(safe);
  }
  if (/^[a-f0-9]{64}$/i.test(hints.author || "")) entry.author = hints.author.toLowerCase();
  quoteHints.set(id, entry);
}
function requestReferencedNote(id, hints = null) {
  if (!id || store.get(id)) return;
  rememberQuoteHints(id, hints);
  if (askedQuotes.has(id)) return;
  askedQuotes.add(id);
  pendingQuotes.add(id);
  if (!quoteTimer) quoteTimer = setTimeout(flushQuotes, 80);
}
function flushQuotes() {
  quoteTimer = null;
  const ids = [...pendingQuotes].slice(0, 40);
  ids.forEach((id) => pendingQuotes.delete(id));
  if (!ids.length) return;
  if (pendingQuotes.size) quoteTimer = setTimeout(flushQuotes, 150);
  const remaining = new Set(ids);
  const accept = (e) => {
    if (NON_QUOTABLE_EVENT_KINDS.has(e.kind)) return;
    remaining.delete(e.id);
    if (store.put(e)) {
      fetchProfile(e.pubkey);
      drawNotes();
      if (selected === "notifications") notificationsPage.refresh();
      if (["article", "community"].includes(selected)) social.refresh?.();
    }
  };
  let sub, fallbackSub, done = false, fallbackStarted = false;
  const finishAll = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    clearTimeout(fallbackTimer);
    sub?.close();
    fallbackSub?.close();
  };
  const startFallback = () => {
    if (done || fallbackStarted || !remaining.size) return;
    fallbackStarted = true;
    clearTimeout(fallbackTimer);
    const queried = new Set(relays);
    const extras = [];
    const addExtra = (url) => {
      const safe = secureRelay(url);
      if (safe && !queried.has(safe) && !extras.includes(safe) && extras.length < 6) extras.push(safe);
    };
    for (const id of remaining) {
      const hint = quoteHints.get(id);
      if (hint) {
        for (const u of hint.relays) addExtra(u);
        if (hint.author) for (const u of directory.relaysFor(hint.author, "write")) addExtra(u);
      }
    }
    for (const u of defaults) addExtra(u);
    if (!extras.length) return;
    const missIds = [...remaining];
    try {
      fallbackSub = messagingPool.subscribeMany(extras, { ids: missIds, limit: missIds.length }, {
        onevent(e) {
          accept(e);
          if (!remaining.size) finishAll();
        },
        oneose() {
          fallbackSub?.close();
        },
      });
    } catch {}
  };
  const timer = setTimeout(finishAll, 6500);
  const fallbackTimer = setTimeout(startFallback, 1200);
  timer.unref?.();
  fallbackTimer.unref?.();
  try {
    sub = pool.subscribeMany(relays, { ids, limit: ids.length }, {
      onevent(e) {
        accept(e);
        if (!remaining.size) finishAll();
      },
      oneose() {
        sub?.close();
        if (remaining.size) startFallback();
        else finishAll();
      },
    });
    if (done) sub?.close();
  } catch {
    startFallback();
  }
}
configureContent({
  getProfile: (key) => profiles.get(key),
  requestProfile: (key) => profileCache.request(key),
  getEvent: (id) => store.get(id),
  isHidden: (e) => muted.has(e.pubkey) || blocked.has(e.pubkey),
  requestEvent: requestReferencedNote,
});
const resolvePerson = createPersonResolver({ getProfiles: () => profiles, discover: profileDiscovery,
  ingest: ({ pubkey, profile }) => profiles.set(pubkey, cleanProfile(profile)),
});
let trustTimer, feedRefreshTimer;
// Resolved once the notification history has arrived (or after 8 s): the contact-list download waits for it, so a
// relay's per-IP budget goes to notifications first.
let notificationsReady = Promise.resolve(), markNotificationsReady = () => {};
const trust = createTrustGraph({
  pool,
  getRelays: () => relays,
  ready: () => notificationsReady,
  onChange: () => {
    clearTimeout(trustTimer);
    trustTimer = setTimeout(() => {
      drawNotes();
      drawTrustStatus();
      social.refresh?.();
      orbit.refresh();
      // Orbit's cards read the web's last 24 hours once the first ring of the graph is known.
      if (pubkey && !trust.loading && trust.graph.trusted.size > 1) pulse.start();
    }, 30);
  },
  // The third ring (follows of follows of follows) only widens what Orbit can recognise.
  onWide: () => orbit.refresh(),
});
const profileGraph = createProfileGraph({
  pool,
  getRelays: () => relays,
  onChange: (key) => {
    if (selected === "profile" && profileKey === key) updateProfileCounts();
  },
});
const followerCounts = createFollowerCounts({
  pool,
  getRelays: () => relays,
  getIndexedCount: indexedFollowers,
  // A saved session not restored yet (the first seconds after a reload) still has its owner's choice: the guest
  // default would query the index for someone who turned it off.
  isIndexEnabled: () => {
    const waiting = !pubkey && loadSession();
    return waiting ? peekPreferences(waiting.identity).followerIndex : getPreferences().followerIndex;
  },
  onChange: (key) => {
    if (selected === "profile" && profileKey === key) updateProfileCounts();
  },
});
let visibleLimit = 40;
let feedLoadEpoch = 0,
  loadingMore = false,
  feedExhausted = false,
  feedCursor = null,
  lastFeedContext = "",
  lastRenderedItems = [],
  lastHasMoreLocal = false,
  feedObserver = null,
  observedSentinel = null,
  scrollCheckFrame = null,
  lastLoadMoreAt = 0,
  threadOrigin = null,
  pendingScrollRestore = null;
function resetFeedPagination() {
  visibleLimit = 40;
  feedLoadEpoch++;
  loadingMore = false;
  feedExhausted = false;
  feedCursor = null;
  lastHasMoreLocal = false;
}
function feedContextKey() {
  if (GATED_VIEWS.has(selected)) return gateKey(selected);
  if (selected === "profile") return `profile|${profileKey || ""}|${profileTab}`;
  if (selected === "thread") return `thread|${threadId || ""}`;
  if (selected === "discover") return `discover|${searchTerm}|${searchKind}`;
  return `${selected}|${pubkey || ""}`;
}
let profileRevSeq = 0;
const profileRevs = new WeakMap();
function profileRevision(p) {
  if (!p) return 0;
  let id = profileRevs.get(p);
  if (id === undefined) {
    id = ++profileRevSeq;
    profileRevs.set(p, id);
  }
  return id;
}
// Timelines hold still once loaded; arrivals wait behind a pill and the Home badge (see feed-gate.js).
let trendingHours = 24;
try { const saved = Number(localStorage.getItem("outkast-trending-hours")); if (TRENDING_WINDOWS.includes(saved)) trendingHours = saved; } catch {}
const GATED_VIEWS = new Set(["global", "following", "wot", "trending"]);
const feedGate = createFeedGate();
const ownPublishedIds = new Set();
// The person's own recent notes, so a reply to one of them is recognised as a reply to them.
const ownNoteIds = new BoundedSet(1000);
const isOwnNote = (id) => ownNoteIds.has(id) || ownPublishedIds.has(id) || (!!pubkey && store.get(id)?.pubkey === pubkey);
const homeFeedMode = () => (pubkey && follows.size ? "following" : "global");
const gateKey = (mode) =>
  [
    mode,
    pubkey || "",
    wotEnabled ? 1 : 0,
    wotMinimum,
    incomingPow,
    feedRelay || "",
    mode === "following" ? (followingReplies ? 1 : 0) : 0,
  ].join("|");
const removed = new Set();
let contactSub = null,
  notificationSub = null,
  searchSub = null,
  chatPeer = null;
const publisher = createPublisher({
  pool,
  getIdentity: () => pubkey,
  getSession: () => signerEpoch,
  onChange: () => drawRelayDiagnostics(),
});
const relayAccess = createRelayAccess({
  pool,
  getIdentity: () => pubkey,
  getSigner,
  getSession: () => signerEpoch,
  onChange: () => drawRelayDiagnostics(),
});
const notifications = new NewestEventMap(5000);
const notificationState = createNotificationState({
  getIdentity: () => pubkey,
});
let notificationPager = null;
const zapValidator = createZapValidator({
  isDeleted: (id) => store.isDeleted(store.get(id)),
  getProfile: resolvePublicProfile,
  getTarget: async (id, address) => {
    if (id) {
      if (store.get(id)) return store.get(id);
      const events = await pool.querySync(relays, {
        ids: [id],
        kinds: [1, 30023, 1068, 1111],
        limit: 1,
      });
      events.forEach((e) => store.put(e));
      return events[0];
    }
    const [kind, author, ...parts] = address.split(":");
    const events = await pool.querySync(relays, {
      kinds: [Number(kind)],
      authors: [author],
      "#d": [parts.join(":")],
      limit: 1,
    });
    events.forEach((e) => store.put(e));
    return events.sort((a, b) => b.created_at - a.created_at)[0];
  },
  retryLater: (receipt, delay) => setTimeout(() => validateZap(receipt), delay),
  onChange: () => {
    updateStats();
    updateBadges();
    if (selected === "notifications") notificationsPage.refresh();
    if (selected === "trending") drawNotes();
    orbit.refresh();
  },
});

const allowedZapNotes = new Set();
// Every receipt gets the offline checks (signatures, invoice, description hash), which are enough to list it as an
// unverified zap in Notifications. Asking the recipient's Lightning provider, the only proof that the payment is real
// and what totals count, stays behind the privacy switch or the note's "verify" action.
function validateZap(event) {
  const target = event.tags.find((t) => t[0] === "e")?.[1];
  const claim = zapValidator.inspect(event);
  if (!privacyEnabled("zap-verification") && !allowedZapNotes.has(target)) return claim;
  return zapValidator.validate(event).then((verified) => verified || claim);
}

const chats = createMessaging({
  pool: messagingPool,
  getRelays: () => relays,
  getIdentity: () => pubkey,
  getSigner: () => getSigner(),
  isBlocked: (key) => blocked.has(key),
  onChange: () => {
    if (selected === "messages") drawMessages();
    updateBadges();
  },
});
const stats = createNoteStats({
  store,
  pool,
  getRelays: () => relays,
  onChange: () => {
    updateStats();
    scheduleFeedRefresh();
  },
});
let publishing = false;
let quoteDialog = null;
const scheduledNotes = createScheduledNotes();
const composer = createComposer({
  getIdentity: () => pubkey,
  getSigner: () => getSigner(),
  message,
  onPublish: publish,
  getProfileName: (key) => profileName(key, profiles.get(key)),
  getRelays: () => relays,
  getEmojiLibrary,
  onLongForm: (text) => {
    if (!pubkey) return message("Connetti la tua identità.");
    openSocial("articles", "", { compose: text });
  },
  onReplyChange: () => {
    if (selected === "thread") drawNotesNow();
  },
  scheduled: {
    list: () => (pubkey ? scheduledNotes.list(pubkey) : []),
    remove: (id) => {
      if (pubkey) scheduledNotes.remove(pubkey, id);
      armSchedule();
    },
    publishNow: (id) => sendScheduledNow(id),
  },
});
const app = document.querySelector("#app");
app.innerHTML = renderShell();
const content = document.querySelector("#content");
initIdentityBadges((identifier, key) => profileDiscovery.verify(identifier, key));
initSensitiveContent();
initLightbox();
initAudioBootstrap();
content.addEventListener("click", (event) => {
  const note = event.target.closest(".note[data-note-id]:not(.notification-item)");
  if (
    !note ||
    event.button > 0 ||
    event.target.closest(
      "a,button,input,textarea,select,summary,details,video,audio,.audio-player,.composer,.guest-composer,[contenteditable]",
    )
  )
    return;
  const selection = window.getSelection();
  if (
    selection &&
    !selection.isCollapsed &&
    note.contains(selection.anchorNode)
  )
    return;
  openEvent(note.dataset.noteId);
});
content.addEventListener("keydown", (event) => {
  if (
    !["Enter", " "].includes(event.key) ||
    !event.target.matches(".note[data-note-id]:not(.notification-item)")
  )
    return;
  event.preventDefault();
  openThread(event.target.dataset.noteId);
});
let notificationsInstance = null,
  notificationsPromise = null;
function loadNotificationsPage() {
  return (notificationsPromise ??= import("./notifications-page.js").then(
    ({ createNotificationsPage }) =>
      (notificationsInstance = createNotificationsPage({
        container: content,
        getIdentity: () => pubkey,
        getItems: notificationItems,
        getProfile: (key) => profiles.get(key),
        getTarget: notificationTarget,
        getZap: (id) => zapValidator.get(id),
        getNote: (id) => store.get(id),
        requestNote: requestReferencedNote,
        isRead: (id) => notificationState.isRead(id),
        markRead: (items) => notificationState.mark(items),
        onChange: updateBadges,
        onProfile: openProfile,
        onOpen: (target) => {
          if (target)
            target.page === "thread"
              ? openEvent(target.id)
              : openSocial(target.page, target.id);
        },
        more: (kinds) => notificationPager?.more(kinds),
        getHorizon: (kinds) => notificationPager?.horizon(kinds) ?? 0,
        isSettled: () => !!notificationPager?.settled(),
        onError: message,
      })),
  ));
}
const notificationsPage = {
  render() {
    if (notificationsInstance) return notificationsInstance.render();
    content.innerHTML = '<div class="empty">Caricamento…</div>';
    loadNotificationsPage()
      .then((page) => {
        if (selected === "notifications") page.render();
      })
      .catch(() => {
        notificationsPromise = null;
        if (selected === "notifications")
          message("Caricamento non riuscito.");
      });
  },
  refresh() {
    notificationsInstance?.refresh();
  },
  reset() {
    notificationsInstance?.reset();
  },
};
let messagesInstance = null,
  messagesPromise = null;
function loadMessagesPage() {
  return (messagesPromise ??= import("./messages-page.js").then(
    ({ createMessagesPage }) =>
      (messagesInstance = createMessagesPage({
        container: content,
        chats,
        getIdentity: () => pubkey,
        getPeer: () => chatPeer,
        setPeer: (key) => (chatPeer = key),
        getProfile: (key) => profiles.get(key),
        requestProfile: (key) => profileCache.request(key),
        follows: () => follows,
        resolvePerson,
        isBlocked: (key) => blocked.has(key),
        onBlock: (key) => personAction("block", key),
        message,
      })),
  ));
}
const messagesPage = {
  render() {
    if (messagesInstance) return messagesInstance.render();
    content.innerHTML = '<div class="empty">Caricamento…</div>';
    loadMessagesPage()
      .then((page) => {
        if (selected === "messages") page.render();
      })
      .catch(() => {
        messagesPromise = null;
        if (selected === "messages") message("Caricamento non riuscito.");
      });
  },
  refresh() {
    messagesInstance?.refresh();
  },
  reset() {
    messagesInstance?.reset();
  },
};
const feedPolls = createFeedPolls({ pool, store, getRelays: () => relays, getIdentity: () => pubkey,
  publish: publishTemplate, open: (id) => openSocial("poll",id), onError: message,
});
const toast = document.querySelector("#toast");
let toastTimeout;
const cards = createProfileCards({
  getProfile: (key) => profiles.get(key),
  requestProfile: (key) => profileCache.request(key),
  getIdentity: () => pubkey,
  isFollowed: (key) => follows.has(key),
  isMuted: (key) => muted.has(key),
  isBlocked: (key) => blocked.has(key),
  onAction: personAction,
});
const interfaceUI = createInterface({
  getIdentity: () => pubkey,
  getProfile: () => profileKey,
  getProfileData: (key) => profiles.get(key),
  onBack: () => goBack(),
});
startTimeUpdates();
let relaysReady = false;
// Refresh what Orbit says every few minutes while the page is open (the pulse itself skips a run that is too soon).
setInterval(() => {
  if (pubkey && !document.hidden && !trust.loading) pulse.start();
}, 5 * 60 * 1000);
// What the web of trust did in the last 24 hours, read in the background for Orbit's cards.
const pulse = createOrbitPulse({
  pool,
  getRelays: () => bulkRelays(relays),
  // The people closest to you: everyone you follow, then the best-endorsed friends of friends.
  getAuthors: () => [...(trust.graph.direct || []), ...(trust.graph.second || [])],
  onChange: () => {
    orbit.refresh();
    if (selected === "trending") drawNotes();
    for (const event of pulse.events()) if (event.kind === 9735 && !zapValidator.valid.has(event.id) && !zapValidator.errors.has(event.id) && !zapValidator.claims.has(event.id)) { store.put(event); void validateZap(event); }
  },
});
const orbit = createOrbit({
  getNotes: () => notes,
  getPulse: () => ({ notes: [...pulse.notes()], events: pulse.events(), loading: pulse.loading, loaded: pulse.loaded }),
  onNote: (id) => openEvent(id),
  onFollow: (key) => toggleFollow(key),
  getView: () => selected,
  getFollows: () => follows,
  getIdentity: () => pubkey,
  getProfile: (key) => profiles.get(key),
  requestProfile: (key) => profileCache.request(key),
  getProfileKey: () => profileKey,
  getThreadIds: () => thread.ids,
  isHidden: (n) => muted.has(n.pubkey) || blocked.has(n.pubkey) || removed.has(n.id) || hiddenByPreferences(n),
  isInWeb: (key) => withinWeb(trust.graph, key),
  getEvents: () => store.values(),
  getZap: (id) => zapValidator.valid.get(id),
  isVerified: (key) => cachedVerifiedIdentity(key, profiles.get(key)),
  relayState: () => ({
    ready: relaysReady,
    offline: navigator.onLine === false,
    online: [...pool.listConnectionStatus().values()].filter(Boolean).length,
    total: relays.length,
  }),
  onSearch: openSearch,
  onProfile: openProfile,
});
const bookmarkManager = createBookmarkManager({
  pool,
  getRelays: () => relays,
  getIdentity: () => pubkey,
  getSigner: () => getSigner(),
  getSession: () => signerEpoch,
  publish: (template) => publishTemplate(template),
  onLocalChange: (id, saved, visibility) => {
    if (saved) {
      bookmarks.add(id);
      visibility === "private" ? privateBookmarks.add(id) : privateBookmarks.delete(id);
    } else {
      bookmarks.delete(id);
      privateBookmarks.delete(id);
    }
    rememberSavedChoice(id, saved);
    persistAccountList("bookmarks", bookmarks);
    drawNotes();
  },
});
// The picker and the custom emoji library are only needed once somebody opens the picker, so they stay out of
// the startup bundle and load on the first click.
let reactionPicker = null, emojiLibrary = null;
async function getEmojiLibrary() {
  const { createCustomEmoji } = await import("../services/custom-emoji-library.js");
  return emojiLibrary ||= createCustomEmoji({
    pool,
    getRelays: () => [...new Set([...relays, ...(pubkey ? directory.relaysFor(pubkey, "write") : [])])],
    getIdentity: () => pubkey, publish: (template) => publishTemplate(template),
  });
}
async function openReactionPicker(button, note, { hover = false } = {}) {
  if (hover && !pubkey) return;
  if (!note) return;
  if (!reactionPicker) {
    try {
      const [library, { createReactionPicker }] = await Promise.all([
        getEmojiLibrary(),
        import("../ui/reaction-picker.js"),
      ]);
      reactionPicker ||= createReactionPicker({
        getIdentity: () => pubkey,
        library,
        message: (text) => message(text),
        onPick: (target, reaction) => interact(7, target, reaction.content, reaction.tags),
      });
    } catch {
      return message("Caricamento non riuscito.");
    }
  }
  // Anchor the picker to something that stays on screen: a menu item disappears as the menu closes, and the
  // timeline may have been redrawn while the picker was loading.
  const shown = (el) => el?.isConnected && el.getClientRects().length > 0;
  const menu = button.closest(".note-more");
  const anchor = [menu ? menu.querySelector("summary") : button, ...[...document.querySelectorAll("[data-react]")].filter((b) => b.dataset.react === note.id)].find(shown);
  if (anchor && (!hover || anchor.matches(":hover"))) reactionPicker.open(anchor, note, { focus: !hover });
}
let shareMenu = null;
async function openShareMenu(button, note) {
  try {
    const { createShareMenu } = await import("../ui/share-menu.js");
    shareMenu ||= createShareMenu({
      getIdentity: () => pubkey, getProfile: (key) => profiles.get(key),
      getPeople: () => [...new Set([...chats.conversations().map((c) => c.peer), ...follows])].filter((key) => !blocked.has(key)),
      resolvePerson, chats, message,
      onSent: (peer) => personAction("dm", peer),
    });
    const anchor = button.isConnected ? button : document.querySelector(`[data-share="${note.id}"]`);
    if (anchor) shareMenu.open(anchor, note);
  } catch { message("Caricamento non riuscito."); }
}
let repostMenu = null;
let followingMenu = null;
async function openFollowingMenu(button, options) {
  try {
    if (!followingMenu) {
      const { createFollowingMenu } = await import("../ui/following-menu.js");
      followingMenu ||= createFollowingMenu({
        isRepliesEnabled: () => followingReplies,
        onSelect: (next) => {
          const switching = selected !== "following";
          const changed = followingReplies !== next;
          followingReplies = next;
          try {
            localStorage.setItem(
              "outkast-following-replies:" + (pubkey || "guest"),
              followingReplies ? "on" : "off",
            );
          } catch {}
          if (switching) {
            userPickedFeed = true;
            selected = "following";
            resetFeedPagination();
            refreshTimeline("following");
            setRoute("following");
            render();
            return;
          }
          if (!changed) return;
          resetFeedPagination();
          drawNotesNow();
        },
      });
    }
    const anchor = button?.isConnected ? button : document.querySelector('#header-tabs [data-feed-mode="following"]');
    if (anchor) followingMenu.open(anchor, options);
  } catch { message("Caricamento non riuscito."); }
}
async function openRepostMenu(button, note) {
  try {
    if (!repostMenu) {
      const { createRepostMenu } = await import("../ui/repost-menu.js");
      repostMenu ||= createRepostMenu({
        isReposted: (target) => !!stats.own(target.id, pubkey, 6).length,
        onRepost: (target) => interact(6, target, JSON.stringify(target)),
        onQuote: (target, anchor) => openQuoteDialog(target, anchor),
      });
    }
    const anchor = button.isConnected ? button : document.querySelector(`[data-repost="${note.id}"]`);
    if (anchor) repostMenu.open(anchor, note);
  } catch { message("Caricamento non riuscito."); }
}
async function openQuoteDialog(note, trigger) {
  if (publishing) return message("Aspetta la fine dell’operazione in corso.");
  const identity = pubkey;
  try {
    const { openQuoteComposer } = await import("./quote-dialog.js");
    if (pubkey !== identity || !trigger?.isConnected) return;
    quoteDialog?.close();
    let opened;
    opened = openQuoteComposer({
      note, trigger, getIdentity: () => pubkey, getProfile: (key) => profiles.get(key), getSigner,
      getRelays: () => relays, getEmojiLibrary, message, onPublish: publishComposer,
      onCancelPublish: () => miningController?.abort(),
      scheduled: {
        list: () => pubkey ? scheduledNotes.list(pubkey) : [],
        remove: (id) => { if (pubkey) scheduledNotes.remove(pubkey, id); armSchedule(); },
        publishNow: sendScheduledNow,
      },
      onClose: () => { if (quoteDialog === opened) quoteDialog = null; },
    });
    quoteDialog = opened;
  } catch { message("Caricamento non riuscito."); }
}
const palette = createPalette({
  getProfiles: () => profiles,
  getNotes: () => notes,
  getFollows: () => follows,
  pages: destinations.map(([id, iconName, label]) => [id, iconName, label]),
  isHidden: (n) => muted.has(n.pubkey) || blocked.has(n.pubkey) || removed.has(n.id) || hiddenByPreferences(n),
  onPage: (id) => document.querySelector(`.nav[data-view="${id}"]`)?.click(),
  onProfile: (key) => openProfile(key),
  onThread: (id) => openEvent(id),
  onSearch: (query) => openSearch(query),
  onArticle: (value, article) => openSocial(article ? "article" : "community", value),
});
const thread = createThreadLoader({
  pool,
  getRelays: () => relays,
  receive: receiveNote,
  getEvent: (id) => store.get(id),
  onChange: () => drawNotes(),
});
let searchKind = "all",
  searchPager = null,
  searchGeneration = 0;
const searchResults = new BoundedMap(2000);
let searchPlan = null;
const searchCandidateIds = new Set();
let socialId = "", socialOptions;
const social = createLazySocialPages({
  container: content,
  store,
  isSaved: isContentSaved,
  toggleSaved: toggleContentSaved,
  getProfile: (key) => profiles.get(key),
  getFollows: () => follows, getTrust: () => trust.graph,
  requestProfile: (key) => profileCache.request(key),
  isBlocked: (key) => blocked.has(key),
  getAuthorRelays: async (key) => {
    await directory.load([key]);
    return [...new Set([...relays, ...directory.relaysFor(key, "write")])];
  },
  pool,
  getRelays: () => relays,
  getIdentity: () => pubkey,
  sendTemplate: publishTemplate,
  message,
  navigate: openSocial,
}, {
  onLoading: () => {
    content.innerHTML = '<p class="search-help" role="status">Caricamento…</p>';
  },
  onError: () => {
    content.innerHTML = '<p class="search-help" role="status">Caricamento non riuscito.</p>';
    message("Caricamento non riuscito.");
  },
});
function openSocial(page, id = "", options) {
  selected = page;
  socialId = id;
  socialOptions = options;
  setRoute(page, id);
  render();
}
async function publishTemplate(template, extra = []) {
  const identity = pubkey;
  if (!identity || template.pubkey !== identity)
    throw new Error("Connetti la tua identità.");
  const event = await getSigner().signEvent(template);
  if (pubkey !== identity) throw new Error("Sessione cambiata.");
  const routed = await directory.destinations(event);
  if (pubkey !== identity) throw new Error("Sessione cambiata.");
  await publishRouted([...new Set([...routed, ...extra])], event);
  return event;
}

function message(t) {
  toast.textContent = translate(t);
  toast.classList.add("show");
  interfaceUI.toast();
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toast.classList.remove("show"), 5000);
}
function escape(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
function render() {
  quoteDialog?.close();
  followingMenu?.close({ focus: false });
  interfaceUI.page(selected);
  orbit.render();
  if (!["global", "following", "wot", "trending", "articles"].includes(selected))
    document.querySelector("#header-tabs").textContent = "";
  cards.close();
  if (selected !== "profile") profileGraph.stop();
  if (selected !== "thread") thread.stop();
  feedPolls.close();
  stats.close();
  social.stop();
  if (
    [
      "articles",
      "article",
      "polls",
      "poll",
      "communities",
      "community",
    ].includes(selected)
  ) {
    if (selected === "articles") mountFeedTabs();
    social.open(selected, socialId, socialOptions);
    socialOptions = undefined;
    return;
  }
  if (selected === "nwc") {
    renderNwc();
    return;
  }
  if (selected === "messages") {
    renderMessages();
    return;
  }
  if (selected === "notifications") {
    renderNotifications();
    return;
  }
  if (selected === "settings") {
    renderSettings();
    return;
  }
  if (selected === "relays") {
    content.innerHTML = `<div class="feed-head"><div><span class="eyebrow">THE NETWORK</span><h2>Relay</h2></div></div><div class="empty">Scegli dove leggere e pubblicare. Le connessioni che aggiungi qui vengono salvate in questo browser.</div><form id="relay-form"><input id="relay-input" placeholder="wss://relay.example oppure ws://localhost:7777" required autocomplete="off" spellcheck="false"><button>Aggiungi</button><label class="relay-local-confirm"><input type="checkbox" id="relay-local-ok"> Il relay ws:// è mio, gira su questo computer e la connessione non è cifrata.</label><p class="settings-hint">I relay pubblici usano wss://. Un relay locale (ws://) è accettato solo se l’indirizzo è localhost o 127.0.0.1, resta su questo browser e non viene mai pubblicato.</p></form><div id="relay-list"></div>`;
    const connected = [...pool.listConnectionStatus()].filter(([, up]) => up).map(([url]) => url.replace(/\/$/, ""));
    document.querySelector("#relay-list").innerHTML = relays
      .map(
        (url, i) =>
          `<div class="relay-row"><span class="relay-dot" data-online="${connected.includes(url.replace(/\/$/, ""))}" role="img" aria-label="${connected.includes(url.replace(/\/$/, "")) ? "Online" : "Non connesso"}"></span><span class="relay-url" data-user-content>${escape(url)}</span>${isLocalRelay(url) ? '<small class="relay-tag">Locale · non cifrato</small>' : ""}<button type="button" data-remove-relay="${i}" aria-label="Rimuovi ${escape(url)}">Rimuovi</button></div>`,
      )
      .join("");
    document.querySelector("#relay-form").onsubmit = (e) => {
      e.preventDefault();
      const raw = document.querySelector("#relay-input").value.trim();
      try {
        if (relays.length >= MAX_RELAYS) return message("Hai raggiunto il numero massimo di relay.");
        if (/^ws:\/\//i.test(raw)) {
          const local = localRelayUrl(raw);
          if (!local)
            return message("Un relay ws:// deve girare su questo computer: usa localhost o 127.0.0.1.");
          if (!document.querySelector("#relay-local-ok").checked)
            return message("Conferma che è un tuo relay locale non cifrato.");
          if (!localRelays.includes(local)) localRelays.push(local);
          saveLocalRelays();
        } else {
          const u = new URL(raw);
          if (u.protocol !== "wss:" || !secureRelay(u.href)) throw 0;
          const href = u.href.replace(/\/$/, "");
          if (!relays.includes(href)) relays.push(href);
          localStorage.setItem(
            pubkey ? "outkast-relays:" + pubkey : "outkast-relays",
            JSON.stringify(publicRelays()),
          );
        }
        location.reload();
      } catch {
        message("Inserisci un indirizzo wss:// valido (o ws://localhost per un relay locale).");
      }
    };
    document.querySelectorAll("[data-remove-relay]").forEach(
      (b) =>
        (b.onclick = () => {
          const [removed] = relays.splice(Number(b.dataset.removeRelay), 1);
          if (isLocalRelay(removed)) {
            localRelays = localRelays.filter((u) => u !== removed);
            saveLocalRelays();
          }
          localStorage.setItem(
            pubkey ? "outkast-relays:" + pubkey : "outkast-relays",
            JSON.stringify(publicRelays()),
          );
          location.reload();
        }),
    );
    mountRelayPreferences();
    mountRelayDiagnostics();
    return;
  }
  if (
    selected === "discover" ||
    selected === "profile" ||
    selected === "thread" ||
    selected === "bookmarks"
  ) {
    renderExplore();
    return;
  }
  content.innerHTML = `<div class="composer"><div class="avatar me" aria-hidden="true">${composerAvatar()}</div><div class="compose-body"><button type="button" id="reply-label" hidden></button><textarea id="note" placeholder="Cosa succede nel tuo mondo?" rows="2"></textarea><div class="compose-actions"><span id="draft-status">Bozza locale</span><button id="publish">Pubblica</button></div></div></div>${selected === "trending" ? `<div class="trending-windows" role="group" aria-label="Periodo tendenze">${TRENDING_WINDOWS.map((hours) => `<button type="button" data-trending-hours="${hours}" aria-pressed="${trendingHours === hours}">${hours} h</button>`).join("")}</div>` : ""}<div class="new-notes"><button type="button" id="feed-new" hidden></button></div><div id="feed"></div><div id="feed-sentinel" class="feed-sentinel" aria-live="polite" hidden></div>`;
  bindFeedActions(document.querySelector("#feed"));
  content.querySelectorAll("[data-trending-hours]").forEach((button) => button.onclick = () => {
    trendingHours = Number(button.dataset.trendingHours);
    try { localStorage.setItem("outkast-trending-hours", String(trendingHours)); } catch {}
    refreshTimeline("trending"); render();
  });
  composer.bind({ context: null });
  document.querySelector("#feed-new").onclick = () => {
    refreshTimeline();
    drawNotesNow();
    scrollToTop();
  };
  mountFeedControls();
  drawNotes();
  if (pendingScrollRestore !== null) {
    const y = pendingScrollRestore;
    pendingScrollRestore = null;
    drawNotesNow();
    window.scrollTo?.({ top: y, behavior: "instant" });
    requestAnimationFrame(() => {
      window.scrollTo?.({ top: y, behavior: "instant" });
      pageSkipScroll.clear();
    });
  }
}
let drawFrame = null, drawDelay = null;
const drawnTimelines = new Set();
function drawNotes() {
  // While a timeline is still settling, batch arrivals instead of re-sorting on every single note.
  // (Only when rows are already on screen: a freshly opened page must paint at once.)
  const settling =
    GATED_VIEWS.has(selected) &&
    !feedGate.isFrozen(gateKey(selected)) &&
    drawnTimelines.has(gateKey(selected)) &&
    !!document.querySelector("#feed .note");
  if (settling) {
    if (drawFrame !== null || drawDelay !== null) return;
    drawDelay = setTimeout(() => {
      drawDelay = null;
      drawNotesNow();
    }, 450);
    return;
  }
  // An urgent draw (new page, own note) overtakes a batched one that is still waiting.
  if (drawDelay !== null) {
    clearTimeout(drawDelay);
    drawDelay = null;
  }
  if (drawFrame !== null) return;
  drawFrame = requestAnimationFrame(() => {
    drawFrame = null;
    drawNotesNow();
  });
}
// The notes a timeline view would show right now, best first (nothing is cut off here).
function timelineNotes(mode) {
  const ranked = rankFeed(
    [...new Map([...notes.values(), ...(mode === "trending" ? pulse.notes() : [])].map((n) => [n.id, n])).values()]
      .filter((n) => !removed.has(n.id) && !hiddenByPreferences(n) && !store.isDeleted(n) && !muted.has(n.pubkey) && !blocked.has(n.pubkey))
      .sort((a, b) => b.created_at - a.created_at),
    {
      mode,
      identity: pubkey,
      follows,
      includeIds: mode === "following" ? ownPublishedIds : null,
      graph: trust.graph,
      wot: wotEnabled,
      minimumPow: incomingPow,
      events: mode === "trending" ? [...store.values(), ...pulse.events()] : store.values(),
      trendingHours,
      getZap: (id) => zapValidator.valid.get(id),
      isVerified: (key) => cachedVerifiedIdentity(key, profiles.get(key)),
      incumbents: new Set(lastRenderedItems.map((n) => n.id)),
    },
  );
  if (mode === "trending") for (const note of ranked) if (!notes.has(note.id)) receiveNote(note, { draw: false });
  const relayHref = mode === "global" && feedRelay ? new URL(feedRelay).href : "";
  const onFeedRelay = (n) =>
    [...(pool.seenOn.get(n.id) || [])].some((r) => new URL(r.url).href === relayHref);
  return ranked.filter(
    (n) =>
      !removed.has(n.id) &&
      !hiddenByPreferences(n) &&
      !store.isDeleted(n) &&
      (!relayHref || onFeedRelay(n)) &&
      !muted.has(n.pubkey) &&
      !blocked.has(n.pubkey) &&
      (mode !== "following" ||
        ((follows.has(n.pubkey) || ownPublishedIds.has(n.id)) &&
          (followingReplies || !isReply(n)))),
  );
}
let settleTimer = 0, homePendingTimer = 0, homePending = 0;
function showNewNotes(count) {
  const pill = document.querySelector("#feed-new");
  if (pill) {
    const hide = !count;
    if (pill.hidden !== hide) pill.hidden = hide;
    if (!hide) {
      const label = count + " " + translate(count === 1 ? "nuova nota" : "nuove note");
      if (pill.textContent !== label) pill.textContent = label;
    }
  }
  if (selected === homeFeedMode()) setHomePending(count);
}
function setHomePending(count) {
  if (homePending === count) return;
  homePending = count;
  updateBadges();
}
// Off the Home page the feed is not drawn, but the badge on Home must still learn about new notes.
function scheduleHomePending() {
  const home = homeFeedMode();
  if (homePendingTimer || selected === home) return;
  homePendingTimer = setTimeout(() => {
    homePendingTimer = 0;
    const mode = homeFeedMode();
    if (selected === mode) return;
    const key = gateKey(mode);
    if (feedGate.isFrozen(key))
      setHomePending(feedGate.pending(key, timelineNotes(mode), { limit: 40, identity: pubkey }));
  }, 1500);
}
function scrollToTop() {
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo?.({ top: 0, behavior: reduced ? "instant" : "smooth" });
}
function refreshTimeline(mode = selected) {
  if (!GATED_VIEWS.has(mode)) return;
  resetFeedPagination();
  // Arrivals go in front of the list the person already has; only Trending is re-ranked from scratch.
  feedGate.refresh(gateKey(mode), { keepOrder: mode !== "trending" });
  if (mode === homeFeedMode()) setHomePending(0);
}
function bindFeedActions(feed) {
  if (!feed || feed.dataset.actionsBound) return;
  feed.dataset.actionsBound = "1";
  let hoverTimer;
  feed.addEventListener("pointerover", (event) => {
    const button = event.target.closest("[data-react]");
    if (!button || button.contains(event.relatedTarget) || event.pointerType !== "mouse") return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      const note = store.get(button.dataset.react);
      if (note && button.isConnected && button.matches(":hover")) openReactionPicker(button, note, { hover: true });
    }, 180);
  });
  feed.addEventListener("pointerout", (event) => {
    const button = event.target.closest("[data-react]");
    if (button && !button.contains(event.relatedTarget)) clearTimeout(hoverTimer);
  });
  feed.addEventListener("click", async (event) => {
    const button = event.target.closest(
      "[data-verify-zaps],[data-delete],[data-media],[data-thread],[data-copy-note],[data-collapse],[data-bookmark],[data-profile],[data-zap],[data-quote],[data-reply],[data-like],[data-react],[data-react-menu],[data-share],[data-repost],[data-follow],[data-mute]",
    );
    if (!button || !feed.contains(button)) return;
    if (button.dataset.verifyZaps) {
      const id = button.dataset.verifyZaps;
      if (allowedZapNotes.size >= 200)
        allowedZapNotes.delete(allowedZapNotes.values().next().value);
      allowedZapNotes.add(id);
      button.disabled = true;
      await Promise.all(
        [...store.events.values()]
          .filter(
            (e) =>
              e.kind === 9735 &&
              e.tags.some((t) => t[0] === "e" && t[1] === id),
          )
          .map(validateZap),
      );
      if (button.isConnected) button.disabled = false;
      updateStats();
      message("Verifica delle ricevute disponibili completata.");
    } else if (button.dataset.delete) {
      if (
        await sendEvent(
          5,
          [
            ["e", button.dataset.delete],
            ["k", "1"],
          ],
          "",
        )
      ) {
        drawNotes();
        message("Richiesta di eliminazione pubblicata.");
      }
    } else if (button.dataset.media) {
      const url = button.dataset.media;
      const media = document.createElement(
        /\.(mp4|webm)(\?|$)/i.test(url)
          ? "video"
          : /\.(mp3|ogg)(\?|$)/i.test(url)
            ? "audio"
            : "img",
      );
      media.src = url;
      media.referrerPolicy = "no-referrer";
      if (media.tagName !== "IMG") media.controls = true;
      else media.alt = "Media della nota";
      media.className = "note-media";
      button.replaceWith(media);
    } else if (button.dataset.thread) {
      if (button.tagName === "A") event.preventDefault();
      openThread(button.dataset.thread);
    } else if (button.dataset.copyNote) {
      const note = store.get(button.dataset.copyNote);
      try {
        const id = nip19.neventEncode({ id: button.dataset.copyNote, author: note?.pubkey });
        await navigator.clipboard.writeText(id);
        message("Identificativo della nota copiato.");
      } catch {
        message("Copia non disponibile in questo browser.");
      }
    } else if (button.dataset.collapse) {
      const id = button.dataset.collapse;
      collapsedBranches.has(id) ? collapsedBranches.delete(id) : collapsedBranches.add(id);
      drawNotes();
    } else if (button.dataset.bookmark) {
      const id = button.dataset.bookmark;
      const saved = !bookmarks.has(id);
      // Settings → Preferences decides where a new bookmark lives. Local never touches the network;
      // private is encrypted to the person's own key; public is a standard NIP-51 entry.
      const visibility = pubkey ? getPreferences().bookmarksVisibility : "local";
      if (visibility === "local") {
        saved ? bookmarks.add(id) : bookmarks.delete(id);
        privateBookmarks.delete(id);
        rememberSavedChoice(id, saved);
        persistAccountList("bookmarks", bookmarks);
        drawNotes();
        return;
      }
      button.disabled = true;
      bookmarkManager
        .set(id, { saved, visibility })
        .then(() => message(saved ? (visibility === "private" ? "Salvata in privato." : "Salvata tra i segnalibri pubblici.") : "Segnalibro rimosso."))
        .catch((err) => message(err.message))
        .finally(() => { button.disabled = false; });
    } else if (button.dataset.profile) {
      if (button.tagName === "A") event.preventDefault();
      openProfile(button.dataset.profile);
    } else if (button.dataset.zap) {
      const note = store.get(button.dataset.zap);
      if (note) zap(note.pubkey, note);
    } else if (button.dataset.quote) {
      const note = store.get(button.dataset.quote);
      if (note) openQuoteDialog(note, button);
    } else if (button.dataset.reply) {
      const note = store.get(button.dataset.reply) || notes.get(button.dataset.reply);
      if (note) composer.reply(note);
    } else if (button.dataset.reactMenu) {
      const note = store.get(button.dataset.reactMenu);
      const details = button.closest("details");
      if (details) details.open = false;
      if (note) openReactionPicker(button, note);
    } else if (button.dataset.react) {
      clearTimeout(hoverTimer);
      reactionPicker?.close({ focus: false });
      const note = store.get(button.dataset.react);
      if (note) interact(7, note, "+");
    } else if (button.dataset.share) {
      const note = store.get(button.dataset.share);
      if (note) openShareMenu(button, note);
    } else if (button.dataset.repost) {
      const note = store.get(button.dataset.repost);
      if (note) openRepostMenu(button, note);
    } else if (button.dataset.follow) {
      toggleFollow(button.dataset.follow);
    } else if (button.dataset.mute) {
      muted.add(button.dataset.mute);
      persistAccountList("muted", muted);
      drawNotes();
    }
  });
}
function canPaginateFeed() {
  const feed = document.querySelector("#feed");
  if (!feed || feed.hidden || !lastRenderedItems.length || feedExhausted) return false;
  if (selected === "bookmarks") return lastHasMoreLocal;
  if (selected === "following" && !follows.size) return false;
  if (selected === "wot" && !trust.graph.second.size) return false;
  return true;
}
function observeFeedSentinel(sentinel) {
  if (!globalThis.IntersectionObserver) return;
  if (!feedObserver) {
    feedObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) maybeLoadMore();
      },
      { rootMargin: "450px" },
    );
  }
  if (observedSentinel !== sentinel) {
    if (observedSentinel) feedObserver.unobserve(observedSentinel);
    observedSentinel = sentinel;
    if (sentinel) feedObserver.observe(sentinel);
  }
}
function updateFeedSentinel() {
  const sentinel = document.querySelector("#feed-sentinel");
  if (!sentinel) {
    observeFeedSentinel(null);
    return;
  }
  const active = canPaginateFeed() || loadingMore;
  sentinel.hidden = !active;
  if (!active) {
    sentinel.dataset.state = "idle";
    sentinel.setAttribute("aria-busy", "false");
    if (sentinel.textContent) sentinel.textContent = "";
    observeFeedSentinel(null);
    return;
  }
  if (loadingMore) {
    sentinel.dataset.state = "loading";
    sentinel.setAttribute("aria-busy", "true");
    const label = translate("Caricamento…");
    if (sentinel.textContent !== label) sentinel.textContent = label;
  } else {
    sentinel.dataset.state = "idle";
    sentinel.setAttribute("aria-busy", "false");
    if (sentinel.textContent) sentinel.textContent = "";
  }
  observeFeedSentinel(sentinel);
}
function maybeLoadMore() {
  if (loadingMore || !canPaginateFeed()) return;
  if (Date.now() - lastLoadMoreAt < 350) return;
  const sentinel = document.querySelector("#feed-sentinel");
  if (!sentinel || sentinel.hidden) return;
  const scrolled = (window.scrollY || document.documentElement.scrollTop || 0) > 0;
  const shortPage = document.documentElement.scrollHeight <= window.innerHeight + 80;
  if (!scrolled && !shortPage) return;
  if (!scrolled && GATED_VIEWS.has(selected) && !feedGate.isFrozen(gateKey(selected))) return;
  const rect = sentinel.getBoundingClientRect();
  if (rect.top > window.innerHeight + 450) return;
  loadMore(lastRenderedItems);
}
window.addEventListener(
  "scroll",
  () => {
    const y = window.scrollY || document.documentElement.scrollTop || 0;
    if (y > 80 && GATED_VIEWS.has(selected) && lastRenderedItems.length && !feedGate.isFrozen(gateKey(selected)))
      feedGate.freeze(gateKey(selected));
    if (scrollCheckFrame !== null || loadingMore || feedExhausted) return;
    scrollCheckFrame = requestAnimationFrame(() => {
      scrollCheckFrame = null;
      maybeLoadMore();
    });
  },
  { passive: true },
);
let pendingThreadFocus = null;
const collapsedBranches = new Set();
const THREAD_DEPTH_LIMIT = 4;
// Hide collapsed branches and anything past the nesting limit ("continue the conversation"),
// then compute exact per-column ancestor/sibling guides for crisp tree rendering.
function visibleThreadRows(layout) {
  const children = new Map(),
    descendants = new Map();
  for (const row of layout)
    if (row.parent) children.set(row.parent, (children.get(row.parent) || 0) + 1);
  // Count full subtree descendants in a single reverse pass (layout is pre-order DFS).
  for (let i = layout.length - 1; i >= 0; i--) {
    const row = layout[i];
    if (row.relation !== "reply" || !row.parent) continue;
    const total = 1 + (descendants.get(row.event.id) || 0);
    descendants.set(row.parent, (descendants.get(row.parent) || 0) + total);
  }
  const rows = [];
  let hideBelow = Infinity;
  for (const row of layout) {
    if (row.depth > hideBelow) continue;
    hideBelow = Infinity;
    if (row.depth > THREAD_DEPTH_LIMIT) continue;
    rows.push({
      ...row,
      replies: children.get(row.event.id) || 0,
      descendants: descendants.get(row.event.id) || 0,
      isLast: true,
      hasVisibleChildren: false,
      guides: [],
    });
    if (row.relation === "reply" && collapsedBranches.has(row.event.id)) hideBelow = row.depth;
  }
  const activeDepths = new Set();
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.relation !== "reply") {
      activeDepths.clear();
      continue;
    }
    row.isLast = !activeDepths.has(row.depth);
    row.hasVisibleChildren =
      i + 1 < rows.length && rows[i + 1].depth === row.depth + 1;
    const guides = [];
    for (let d = 2; d < row.depth; d++) guides.push(activeDepths.has(d));
    row.guides = guides;
    row.jumpsParent = row.depth >= 2 && Boolean(row.parent) && rows[i - 1]?.event.id !== row.parent;
    for (const d of [...activeDepths]) if (d > row.depth) activeDepths.delete(d);
    activeDepths.add(row.depth);
  }
  return rows;
}
function drawNotesNow() {
  const feed = document.querySelector("#feed");
  if (!feed) return;
  bindFeedActions(feed);
  const ctxKey = feedContextKey();
  if (ctxKey !== lastFeedContext) {
    lastFeedContext = ctxKey;
    feedLoadEpoch++;
    loadingMore = false;
    feedExhausted = false;
    feedCursor = null;
    lastHasMoreLocal = false;
  }
  const layout =
    selected === "thread"
      ? threadLayout(
          [...notes.values()].filter((e) => thread.ids.has(e.id)),
          threadId,
        )
      : [];
  const visibleRows = selected === "thread" ? visibleThreadRows(layout) : [];
  const tree = new Map(visibleRows.map((row) => [row.event.id, row]));
  const gated = GATED_VIEWS.has(selected);
  let candidates = gated
    ? []
    : selected === "thread"
      ? visibleRows.map((row) => row.event)
      : [...notes.values()].sort((a, b) => b.created_at - a.created_at);
  // A profile's Repost tab is ordered by when it was reposted, not by the age of the original note.
  if (selected === "profile" && profileTab === "reposts") candidates.sort((a, b) => (profileReposts.get(b.id) || 0) - (profileReposts.get(a.id) || 0));
  if (selected === "discover" && searchPlan?.order === "top") candidates.sort((a,b) => { const score = (e) => { const c = stats.counts(e.id); return c.reactions + c.reposts * 2 + c.replies * 3; }; return score(b)-score(a) || b.created_at-a.created_at; });
  let items;
  if (gated) {
    const out = feedGate.update(gateKey(selected), timelineNotes(selected), { limit: visibleLimit, identity: pubkey });
    items = out.notes;
    lastHasMoreLocal = false;
    showNewNotes(out.pending);
    clearTimeout(settleTimer);
    // From the first non-empty draw on, arrivals are batched while the list settles.
    if (items.length) drawnTimelines.add(gateKey(selected));
    // Still settling: look again shortly, so the list freezes even if no further note arrives.
    // An empty list needs no timer: the first arrival draws it.
    if (out.phase === "loading" && items.length) settleTimer = setTimeout(drawNotes, 800);
  } else {
    const relayHref = selected === "global" && feedRelay ? new URL(feedRelay).href : "";
    const filtered = candidates.filter(
      (n) =>
        !removed.has(n.id) && !hiddenByPreferences(n) &&
        (selected === "thread" || !store.isDeleted(n)) &&
        (!relayHref ||
          [...(pool.seenOn.get(n.id) || [])].some(
            (r) => new URL(r.url).href === relayHref,
          )) &&
        !muted.has(n.pubkey) &&
        !blocked.has(n.pubkey) &&
        (selected !== "following" || follows.has(n.pubkey)) &&
        (selected !== "profile" || belongsToProfileTab(n, profileTab, { key: profileKey, reposts: profileReposts })) &&
        (selected !== "discover" || !searchPlan || searchPlan.matches(n)) &&
        (selected !== "discover" || ["all", "notes"].includes(searchKind)) &&
        (selected !== "bookmarks" || bookmarks.has(n.id)) &&
        (selected !== "thread" || thread.ids.has(n.id)),
    );
    lastHasMoreLocal = filtered.length > visibleLimit;
    items = filtered.slice(0, visibleLimit);
  }
  lastRenderedItems = items;
  const withReplyContext = selected === "following" && followingReplies;
  const replyParents = new Map();
  if (withReplyContext) for (const n of items) {
    const id = parentId(n);
    if (!id || id === n.id) continue;
    const parent = store.get(id);
    if (!parent) { requestReferencedNote(id); continue; }
    if (parent.kind === 1 && !removed.has(id) && !store.isDeleted(parent) &&
      !hiddenByPreferences(parent) && !muted.has(parent.pubkey) && !blocked.has(parent.pubkey))
      replyParents.set(n.id, parent);
  }
  const threadComposer =
    selected === "thread" ? document.querySelector("#thread-composer") : null;
  const noteRow = (n, { conversation = "", replyParent = null } = {}) => ({
        id: n.id,
        revision: JSON.stringify([
          n.id,
          conversation,
          replyParent?.id,
          profileRevision(profiles.get(replyParent?.pubkey)),
          profileRevision(profiles.get(n.pubkey)),
          follows.has(n.pubkey),
          bookmarks.has(n.id),
          n.pubkey === pubkey,
          selected,
          selected === "profile" ? profileTab : "",
          threadId,
          store.isDeleted(n),
          getLocale(),
          privacyRevision(),
          tree.get(n.id)?.depth,
          tree.get(n.id)?.relation,
          tree.get(n.id)?.replies,
          tree.get(n.id)?.descendants,
          tree.get(n.id)?.isLast,
          tree.get(n.id)?.hasVisibleChildren,
          tree.get(n.id)?.guides?.map((v) => (v ? 1 : 0)).join(""),
          tree.get(n.id)?.jumpsParent,
          tree.get(n.id)?.missingParent || "",
          collapsedBranches.has(n.id),
          quotedIds(n).map((id) => { const q = store.get(id); return q ? `${q.id}:${profileRevision(profiles.get(q.pubkey))}` : "0"; }).join(","),
        ]),
        render: () => {
          const p = profiles.get(n.pubkey) || {};
          const branch = tree.get(n.id);
          const deleted = store.isDeleted(n);
          const own = n.pubkey === pubkey;
          const parentName = (id) => {
            const parent = store.get(id);
            return profileName(parent?.pubkey || n.pubkey, profiles.get(parent?.pubkey));
          };
          const context =
            replyParent
              ? `<div class="thread-context"><button type="button" data-thread="${replyParent.id}">${icon("reply", 13)}In risposta a <span data-user-content>${escape(parentName(replyParent.id))}</span></button></div>`
              : branch?.relation === "selected"
              ? '<div class="thread-label">Nota selezionata</div>'
              : branch?.relation === "ancestor"
                ? ""
                : branch?.missingParent
                  ? `<div class="thread-context"><button type="button" data-thread="${branch.missingParent}">${icon("reply", 13)}Risposta</button></div>`
                  : branch?.jumpsParent && notes.has(branch.parent)
                    ? `<div class="thread-context"><button type="button" data-thread="${branch.parent}">${icon("reply", 13)}In risposta a <span data-user-content>${escape(parentName(branch.parent))}</span></button></div>`
                    : selected !== "thread" && branch?.parent
                      ? `<div class="thread-context"><button type="button" data-thread="${branch.parent}">${icon("reply", 13)}In risposta a <span data-user-content>${escape(parentName(branch.parent))}</span></button></div>`
                      : selected !== "thread" && parentId(n)
                        ? `<div class="thread-context"><button type="button" data-thread="${parentId(n)}">${icon("reply", 13)}Risposta</button></div>`
                        : "";
          const classes = ["note"];
          if (conversation) classes.push("conversation-" + conversation);
          if (branch) {
            classes.push("thread-note", "thread-level-" + Math.min(branch.depth, THREAD_DEPTH_LIMIT));
            if (branch.relation === "selected") classes.push("thread-selected");
            if (branch.relation === "ancestor") classes.push("thread-ancestor");
            if (branch.relation === "selected" || branch.relation === "reply") if (branch.replies) classes.push("has-replies");
            if (branch.hasVisibleChildren) classes.push("has-visible-children");
          }
          const guidesMarkup =
            branch?.relation === "reply" && branch.depth >= 2
              ? `<div class="thread-guides" aria-hidden="true">${branch.guides
                  .map((on) => `<span class="thread-guide${on ? " is-line" : ""}"></span>`)
                  .join("")}<span class="thread-guide is-branch${branch.isLast ? "" : " is-cont"}"></span></div>`
              : "";
          const body = n.kind === 1068
            ? pollCard(n)
            : deleted
              ? '<p class="note-deleted" data-user-content>Nota eliminata dall’autore</p>'
              : `<p data-user-content>${renderText(n.content, { event: n })}</p>`;
          const hiddenCount = branch?.descendants || branch?.replies || 0;
          const collapse = branch?.relation === "reply" && branch.replies && branch.depth < THREAD_DEPTH_LIMIT
            ? `<button type="button" class="note-collapse" data-collapse="${n.id}" aria-expanded="${!collapsedBranches.has(n.id)}">${icon("chevronDown", 14)}<span>${collapsedBranches.has(n.id) ? hiddenCount + " risposte nascoste" : "Comprimi risposte"}</span></button>`
            : "";
          const deeper = branch?.depth === THREAD_DEPTH_LIMIT && branch.replies
            ? `<button type="button" class="note-deeper" data-thread="${n.id}">Continua la conversazione ${icon("chevronRight", 14)}</button>`
            : "";
          return `<article class="${classes.join(" ")}" data-note-id="${n.id}" ${branch ? `data-thread-depth="${branch.depth}"` : ""} tabindex="0" aria-label="Apri conversazione">`
            + guidesMarkup
            + `<div class="note-rail">${avatar(n.pubkey, p)}</div>`
            + `<div class="note-body">${selected === "profile" && profileTab === "reposts" ? `<div class="thread-context repost-context">${icon("repost", 13)}<span data-user-content>${escape(profileName(profileKey, profiles.get(profileKey)))}</span> ha fatto repost</div>` : ""}${context}`
            + `<div class="note-head"><div class="note-who"><button class="profile-link" data-user-content data-profile="${n.pubkey}">${identityLabel(n.pubkey, p)}</button><div class="note-meta"><span class="handle" data-user-content>${escape(typeof p.name === "string" && p.name ? "@" + p.name : "")}</span>${timeMarkup(n.created_at)}</div></div>${noteMenu(n, { followed: follows.has(n.pubkey), own })}</div>`
            + body
            + `<div class="note-counts" data-counts="${n.id}" aria-live="polite"></div>`
            + noteActions(n, { saved: bookmarks.has(n.id) })
            + collapse + deeper
            + `</div></article>`;
        },
      });
  const rows = items.length
    ? items.map((n) => {
        const parent = replyParents.get(n.id);
        if (!parent) return noteRow(n);
        const before = noteRow(parent, { conversation: "parent" });
        const after = noteRow(n, { conversation: "reply", replyParent: parent });
        return {
          id: "conversation:" + n.id,
          revision: JSON.stringify([before.revision, after.revision]),
          render: () => `<div class="timeline-conversation" data-note-id="conversation:${n.id}">${before.render()}${after.render()}</div>`,
        };
      })
    : selected === "profile"
      ? `<div class="empty feed-empty"><strong>${{ notes: "Nessuna nota trovata.", replies: "Nessuna risposta trovata.", reposts: "Nessun repost trovato.", media: "Nessun media trovato." }[profileTab] || "Nessun contenuto trovato."}</strong><p>I relay consultati non ne hanno restituiti.</p></div>`
    : `<div class="empty feed-empty"><strong>${pubkey && wotEnabled ? "Nessuna nota nella rete fidata." : selected === "trending" ? "Nessuna tendenza verificata al momento." : "Qui iniziano le conversazioni."}</strong><p>${pubkey && wotEnabled ? "Segui alcune persone per costruire la tua rete. Il filtro non viene disattivato automaticamente." : "Le note arriveranno dai relay selezionati."}</p><button type="button" data-go="discover">Esplora Nostr</button></div>`;
  if (Array.isArray(rows) && threadComposer) {
    const replyId = composer.replyTarget();
    const targetId = replyId && rows.some((r) => r.id === replyId) ? replyId : threadId;
    const inline = targetId !== threadId;
    threadComposer.classList.toggle("is-inline-reply", inline);
    if (inline && tree.get(targetId))
      threadComposer.dataset.replyDepth = String(Math.min(tree.get(targetId).depth, THREAD_DEPTH_LIMIT));
    else delete threadComposer.dataset.replyDepth;
    const index = rows.findIndex((row) => row.id === targetId);
    if (index >= 0)
      rows.splice(index + 1, 0, {
        id: "thread-composer",
        node: threadComposer,
      });
  }
  updateFeed(feed, rows);

  if (pendingThreadFocus && selected === "thread") {
    const note = feed.querySelector(`[data-note-id="${pendingThreadFocus}"]`);
    if (note) {
      pendingThreadFocus = null;
      requestAnimationFrame(() => {
        if (note.isConnected) {
          note.scrollIntoView({ block: "start", behavior: "instant" });
          note.focus({ preventScroll: true });
        }
      });
    }
  }
  if (selected === "thread" && thread.missing.size) {
    const missing = document.createElement("p");
    missing.className = "search-help";
    missing.textContent =
      "Uno o più messaggi precedenti non sono disponibili sui relay selezionati.";
    feed.prepend(missing);
  }
  if (selected === "thread" && thread.limited) {
    const status = document.createElement("p");
    status.className = "search-help";
    status.textContent =
      "Questa conversazione è molto grande: apri un ramo per continuare la lettura.";
    feed.append(status);
  }
  updateFeedSentinel();
  const monitored =
    selected === "discover" && searchPlan?.needsEngagement ? candidates.filter((n) => searchCandidateIds.has(n.id)).slice(0,120) :
    selected === "trending"
      ? rankFeed([...notes.values()], {
          mode: "global",
          identity: pubkey,
          follows,
          graph: trust.graph,
          wot: wotEnabled,
          minimumPow: incomingPow,
          events: store.values(),
        })
          .filter(
            (n) =>
              !blocked.has(n.pubkey) &&
              !muted.has(n.pubkey) &&
              Date.now() / 1000 - n.created_at <= trendingHours * 3600,
          )
          .slice(0, 120)
      : [...new Map([...items, ...replyParents.values()].map((n) => [n.id, n])).values()];
  stats.watch(monitored.map((n) => n.id));
  feedPolls.refresh(feed);
  updateStats();
}
let statsFrame = null;
function updateStats() {
  if (statsFrame !== null) return;
  statsFrame = requestAnimationFrame(() => {
    statsFrame = null;
    updateStatsNow();
  });
}
let compactLocale = "",
  compactFormatter = null;
const compact = (n) => {
  if (!(n > 0)) return "";
  const locale = getLocale();
  if (locale !== compactLocale || !compactFormatter) {
    compactLocale = locale;
    compactFormatter = new Intl.NumberFormat(locale, {
      notation: "compact",
      maximumFractionDigits: 1,
    });
  }
  return compactFormatter.format(n);
};
function updateStatsNow() {
  document.querySelectorAll("[data-counts]").forEach((el) => {
    const id = el.dataset.counts;
    const counts = stats.counts(id);
    const zaps = zapValidator.total({ eventId: id });
    const text = `${counts.replies} risposte · ${counts.reactions} reazioni · ${counts.reposts} repost · ${zaps.sats} sat verificati`;
    if (el.dataset.countsText !== text) {
      el.dataset.countsText = text;
      el.textContent = text;
    }
    const note = el.closest(".note");
    if (!note) return;
    const setCount = (key, value) => {
      const node = note.querySelector(`[data-count-for="${key}"]`);
      const label = compact(value);
      if (node && node.textContent !== label) node.textContent = label;
    };
    setCount("reply", counts.replies);
    setCount("like", counts.reactions);
    setCount("repost", counts.reposts);
    setCount("zap", zaps.sats);
    const zap = note.querySelector(".act-zap");
    if (zap) zap.dataset.state = zaps.sats > 0 ? "confirmed" : "idle";
    for (const [field, kind] of [
      ["like", 7],
      ["repost", 6],
    ]) {
      const button = note.querySelector(`.act-${field}`);
      if (!button) continue;
      const own = stats.own(id, pubkey, kind);
      const active = !!own.length;
      if (kind === 7) updateNoteReaction(button, own[0]);
      if (button.getAttribute("aria-pressed") === String(active)) continue;
      button.setAttribute("aria-pressed", String(active));
      button.title = active
        ? kind === 7 ? "Cambia o annulla reazione" : "Annulla repost o cita"
        : kind === 7 ? "Scegli una reazione" : "Ripubblica o cita";
      const label = button.querySelector(".button-label");
      if (label) label.textContent = button.title;
      if (active) interfaceUI.animate(button.querySelector("svg"), [{ transform: "scale(.7)" }, { transform: "scale(1.25)" }, { transform: "scale(1)" }], { duration: 260 });
    }
  });
}
// Mines (if the person asked for proof of work), signs, routes and files one note. Shared by "Pubblica" and by
// scheduled notes that come due, so both take exactly the same path to the relays.
async function sendNote(template, { signal, onProgress, onSending = () => {} } = {}) {
  const identity = pubkey;
  const mined = outgoingPow
    ? await mineEventLocally(template, outgoingPow, { signal, onProgress })
    : template;
  signal?.throwIfAborted();
  if (pubkey !== identity) throw new Error("Sessione cambiata.");
  const event = await getSigner().signEvent(mined);
  signal?.throwIfAborted();
  if (pubkey !== identity || event.pubkey !== identity || !verifyEvent(event))
    throw new Error("Sessione cambiata.");
  const destinations = await directory.destinations(event);
  signal?.throwIfAborted();
  if (pubkey !== identity) throw new Error("Sessione cambiata.");
  onSending();
  await publishRouted(destinations, event);
  ownPublishedIds.add(event.id);
  receiveNote(event);
  return event;
}
const whenText = (ms) =>
  new Date(ms).toLocaleString(undefined, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
function scheduleSnapshot(snapshot, source = composer) {
  const { kind, tags, content } = snapshot.event;
  scheduledNotes.add(pubkey, { due: snapshot.scheduleAt, event: { kind, tags, content } });
  source.clear(snapshot);
  composer.refreshScheduled();
  armSchedule();
  message(
    `Nota programmata per ${whenText(snapshot.scheduleAt)}. Resta su questo dispositivo: OUTKAST deve essere aperto a quell’ora.`,
  );
}
let scheduleTimer = 0,
  scheduleBusy = false,
  missedAnnounced = "";
function armSchedule() {
  clearTimeout(scheduleTimer);
  if (!pubkey) return;
  const wait = scheduledNotes.nextIn(pubkey);
  if (!Number.isFinite(wait)) return;
  // Never sleep long: a laptop that wakes up late must notice within a minute.
  scheduleTimer = setTimeout(runScheduled, Math.min(Math.max(wait, 1000), 60000));
}
async function sendScheduledItem(item, owner) {
  if (pollEnded(item)) {
    message("Il sondaggio programmato era già scaduto: non è stato pubblicato.");
    return false;
  }
  await sendNote(dueEvent(item, owner));
  return true;
}
async function runScheduled() {
  clearTimeout(scheduleTimer);
  const owner = pubkey;
  if (!owner || scheduleBusy) return armSchedule();
  scheduleBusy = true;
  try {
    const { ready, missed } = scheduledNotes.due(owner);
    const missedKey = missed.map((m) => m.id).join(",");
    if (missed.length && missedKey !== missedAnnounced) {
      missedAnnounced = missedKey;
      message(
        missed.length === 1
          ? "Una nota programmata è scaduta mentre OUTKAST era chiuso. Aprila da “Programma” per pubblicarla o annullarla."
          : `${missed.length} note programmate sono scadute mentre OUTKAST era chiuso. Aprile da “Programma” per pubblicarle o annullarle.`,
      );
    }
    for (const entry of ready) {
      const item = scheduledNotes.take(owner, entry.id);
      if (!item) continue;
      try {
        if (await sendScheduledItem(item, owner)) message("Nota programmata pubblicata.");
      } catch (error) {
        scheduledNotes.restore(owner, item);
        message(`Nota programmata non inviata, riprovo: ${error.message || "controlla firmatario e relay."}`);
      }
    }
  } finally {
    scheduleBusy = false;
    composer.refreshScheduled();
    armSchedule();
  }
}
async function sendScheduledNow(id) {
  const owner = pubkey;
  if (!owner) return;
  const item = scheduledNotes.take(owner, id);
  if (!item) return;
  try {
    if (await sendScheduledItem(item, owner)) message("Nota pubblicata.");
  } catch (error) {
    scheduledNotes.restore(owner, item);
    message(error.message || "Pubblicazione non riuscita: controlla estensione e relay.");
  } finally {
    composer.refreshScheduled();
    armSchedule();
  }
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) runScheduled();
});
window.addEventListener("online", () => runScheduled());
function publish() {
  return publishComposer(composer);
}
async function publishComposer(source, { onError = message, onSending } = {}) {
  if (publishing) return;
  if (!pubkey) return onError("Connetti prima un’estensione Nostr.");
  let snapshot;
  try {
    const rootNote = selected === "thread" ? store.get(threadId) || notes.get(threadId) : null;
    if (source === composer && selected === "thread" && !rootNote)
      return onError("La nota selezionata non è disponibile.");
    snapshot = source.snapshot({
      replyTo: source === composer && selected === "thread" ? rootNote : null,
    });
    if (snapshot.scheduleAt) { scheduleSnapshot(snapshot, source); return true; }
  } catch (err) {
    return onError(err.message);
  }
  publishing = true;
  source.setBusy(true);
  try {
    miningController = new AbortController();
    const cancelMining = document.querySelector("#cancel-mining");
    if (cancelMining) {
      document.querySelector("#mining-indicator").hidden = outgoingPow === 0;
      cancelMining.hidden = outgoingPow === 0;
      cancelMining.onclick = () => miningController.abort();
    }
    await sendNote(snapshot.event, {
      signal: miningController.signal,
      onSending,
      onProgress: () => {
        const status = document.querySelector("#mining-status");
        if (status) status.textContent = "Proof of work in corso…";
      },
    });
    miningController = null;
    document.querySelector("#mining-indicator").hidden = true;
    const publishedParent = parentId(snapshot.event);
    if (selected === "thread" && publishedParent) collapsedBranches.delete(publishedParent);
    source.clear(snapshot);
    message(snapshot.event.kind === 1068 ? "Sondaggio pubblicato." : "Nota pubblicata su almeno un relay.");
    feedback.celebrate("publish", document.querySelector("#publish"));
    return true;
  } catch (error) {
    onError(
      error.name === "AbortError"
        ? outgoingPow ? "Mining annullato: la bozza è conservata." : "Pubblicazione annullata: la bozza è conservata."
        : error.message ||
            "Pubblicazione non riuscita: controlla estensione e relay.",
    );
  } finally {
    publishing = false;
    miningController = null;
    document.querySelector("#mining-indicator").hidden = true;
    document.querySelector("#cancel-mining")?.setAttribute("hidden", "");
    const miningStatus = document.querySelector("#mining-status");
    if (miningStatus) miningStatus.textContent = "";
    source.setBusy(false);
  }
}
let restoring = false, restoreRetry = 0, restoreTimer = 0, manualRestoreTried = false, switching = false;
// Releases everything that belongs to the signed-in identity. Sign-out and switching account both go through it, so
// the two cannot drift. It neither tells the signer nor forgets the account: the caller decides that.
function endSession({ draw = true } = {}) {
  quoteDialog?.close();
  contactSub?.close();
  notificationSub?.close();
  chats.stop();
  nwc.disconnect();
  notificationPager?.reset();
  notificationPager = null;
  notifications.clear();
  ownNoteIds.clear();
  notificationsPage.reset();
  messagesPage.reset();
  notificationState.load();
  chatPeer = null;
  signer = null;
  signerEpoch++;
  miningController?.abort();
  trust.stop();
  profileGraph.stop();
  pubkey = null;
  loadExperience();
  applyRelaySelection(storedArray("outkast-relays", defaults));
  publisher.clear();
  relayAccess.reset();
  composer.switchIdentity();
  armSchedule();
  pulse.reset();
  switchAccountLists();
  notificationState.load();
  updateBadges();
  social.resetIdentity();
  followingGeneration++;
  contactsReady = false;
  follows = new Set();
  contactTags = [];
  contactContent = "";
  if (followingSub) followingSub.close();
  followingSub = null;
  delete document.querySelector("#login").dataset.userContent;
  document.querySelector("#login").textContent = "Connetti";
  ownPublishedIds.clear();
  userPickedFeed = false;
  if (selected === "following") selected = "global";
  resetFeedPagination();
  if (draw) render();
}
// Logs out of the active account only: it is forgotten in this browser and its signer is told. Another remembered
// account, if there is one, takes over; otherwise the person is a guest again.
async function signOut() {
  const leaving = remoteSession;
  remoteSession = null; // its logout finishes by itself; the next remote sign-in builds a new session
  leaving?.logout();
  clearSession();
  endSession();
  message("Sessione disconnessa.");
  const next = loadAccounts()[0];
  if (next) await switchAccount(next.identity);
}
// Leaves the current account (which stays signed in) and starts the given session. The new remote link, if any, is
// already connected: nothing is torn down until the next account is known to work.
function adoptSession({ identity, raw, kind, remote = null }) {
  const previous = remoteSession;
  endSession({ draw: false });
  if (previous && previous !== remote) previous.close();
  if (remote) remoteSession = remote;
  startSession(identity, raw, { kind });
}
const switchProblem = (error) =>
  TRANSIENT.test(String(error?.message))
    ? "Questo account non risponde: riprova tra poco."
    : error?.message || "Non sono riuscito a cambiare account.";
async function switchAccount(identity) {
  const saved = loadAccounts().find((a) => a.identity === identity);
  if (!saved || identity === pubkey || switching || restoring) return false;
  switching = true;
  const login = document.querySelector("#login");
  login.disabled = true;
  let candidate = null;
  try {
    let raw;
    if (saved.kind === "nip07") {
      raw = await waitForExtension(3000);
      if (!raw) throw new Error("Estensione non disponibile.");
      if ((await raw.getPublicKey()) !== identity)
        throw new Error("L’estensione usa un altro account: cambialo nell’estensione e riprova.");
    } else {
      message("Cambio account…");
      candidate = await newRemoteSession();
      const result = await candidate.restore(saved);
      if (result.identity !== identity)
        throw new Error("Il signer remoto ora usa un’altra identità: rimuovi l’account e collegalo di nuovo.");
      raw = result.signer;
    }
    adoptSession({ identity, raw, kind: saved.kind, remote: candidate });
    return true;
  } catch (error) {
    candidate?.close();
    message(switchProblem(error));
    return false;
  } finally {
    switching = false;
    login.disabled = false;
  }
}
function removeAccount(identity) {
  if (identity === pubkey) return;
  forgetAccount(identity);
  accountMenu?.refresh();
  message("Account rimosso da questo browser. Puoi revocare l’accesso anche dal signer.");
}
async function addAccount() {
  if (switching || restoring) return;
  if (loadAccounts().length >= MAX_ACCOUNTS) return message("Hai raggiunto il numero massimo di account: rimuovine uno prima di aggiungerne un altro.");
  try {
    const { showAccountChoice } = await import("./login-dialog.js");
    showAccountChoice({ extension: !!getSigner(), onExtension: addExtensionAccount, onRemote: addRemoteAccount });
  } catch {
    message("Caricamento non riuscito.");
  }
}
async function addExtensionAccount() {
  try {
    const raw = window.nostr;
    const identity = await raw.getPublicKey();
    if (identity === pubkey) return message("Questo account è già in uso.");
    adoptSession({ identity, raw, kind: "nip07" });
    message("Account aggiunto.");
  } catch {
    message("Connessione annullata o non disponibile.");
  }
}
async function addRemoteAccount() {
  try {
    const [session, { showRemoteLogin }] = await Promise.all([newRemoteSession(), import("./login-dialog.js")]);
    remoteAuth = showRemoteLogin({
      session,
      getRelays: () => relays,
      onConnected: async (result) => {
        if (result.identity === pubkey) {
          session.close();
          throw new Error("Questo account è già in uso.");
        }
        adoptSession({ identity: result.identity, raw: result.signer, kind: "nip46", remote: session });
        message("Account aggiunto.");
      },
    });
  } catch {
    message("Caricamento non riuscito.");
  }
}
// The menu behind the signed-in button is built on first use: it is not needed to start Home.
let accountMenu = null;
async function toggleAccountMenu() {
  if (!accountMenu) {
    const { createAccountMenu } = await import("../ui/account-menu.js");
    accountMenu ||= createAccountMenu({
      anchor: document.querySelector("#login"),
      getAccounts: () => loadAccounts(),
      getActive: () => pubkey,
      getProfile: (key) => profiles.get(key),
      requestProfile: (key) => profileCache.request(key),
      canAdd: () => loadAccounts().length < MAX_ACCOUNTS,
      onSwitch: (key) => switchAccount(key),
      onAdd: addAccount,
      onRemove: removeAccount,
      onLogout: signOut,
    });
  }
  accountMenu.toggle();
}
document.querySelector("#login").onclick = async () => {
  if (pubkey) return toggleAccountMenu();
  // A remembered remote signer that could not be reached yet: the first click tries it again, the next
  // one falls through to the browser extension.
  if (loadSession()?.kind === "nip46" && !manualRestoreTried) {
    manualRestoreTried = true;
    restoreRetry = 0;
    return restoreSession();
  }
  if (!getSigner())
    return message("Installa un’estensione Nostr compatibile con NIP-07.");
  try {
    const raw = window.nostr;
    const identity = await raw.getPublicKey();
    startSession(identity, raw, { kind: "nip07" });
    message("Identità connessa.");
  } catch {
    message("Connessione annullata o non disponibile.");
  }
};
// One path for every way of signing in (extension, remote signer, automatic restore), so they cannot drift.
function startSession(identity, raw, { kind } = {}) {
  pubkey = identity;
  const version = ++signerEpoch;
  signer = guardSigner(
    raw,
    identity,
    () => pubkey === identity && version === signerEpoch,
  );
  restoreRetry = 0;
  manualRestoreTried = false;
  if (kind === "nip07") saveSession({ kind, identity });
  else if (kind === "nip46") persistRemoteSession(identity);
  composer.switchIdentity();
  armSchedule();
  pulse.reset();
  setTimeout(runScheduled, 2500);
  switchAccountLists();
  notificationState.load();
  updateBadges();
  social.resetIdentity();
  const login = document.querySelector("#login");
  login.disabled = false;
  login.textContent = profileName(pubkey, profiles.get(pubkey));
  loadExperience();
  loadOwnRelays();
  loadFollows();
  startNotifications();
  fetchProfile(pubkey);
  for (const account of loadAccounts()) fetchProfile(account.identity);
  render();
}
function persistRemoteSession(identity) {
  const snapshot = remoteSession?.snapshot();
  if (snapshot && !saveSession({ kind: "nip46", identity, ...snapshot }))
    message("Questo browser non permette di ricordare la sessione: dovrai ricollegare il signer dopo la chiusura.");
}
// The remote signer pulls in the whole NIP-46 stack: load it on first use so Home starts without it.
let remoteModule = null;
async function newRemoteSession() {
  remoteModule ||= import("../services/remote-signer.js").catch((error) => {
    remoteModule = null;
    throw error;
  });
  const { createRemoteSession } = await remoteModule;
  return createRemoteSession({ onAuth: (url) => remoteAuth(url) });
}
async function ensureRemoteSession() {
  if (!remoteSession) {
    const made = await newRemoteSession();
    remoteSession ||= made; // two callers may both have waited: the first one in wins
  }
  return remoteSession;
}
document.querySelector("#remote-login").onclick = async () => {
  if (restoring) return message("Riconnessione in corso…");
  if (pubkey)
    return message(
      "Disconnetti la sessione attuale prima di collegare un signer remoto.",
    );
  if (remoteLoginLoading) return;
  const epoch = signerEpoch;
  const button = document.querySelector("#remote-login");
  remoteLoginLoading = true;
  button.disabled = true;
  try {
    const [session, { showRemoteLogin }] = await Promise.all([
      ensureRemoteSession(),
      import("./login-dialog.js"),
    ]);
    if (pubkey || signerEpoch !== epoch) return;
    remoteAuth = showRemoteLogin({
      session,
      getRelays: () => relays,
      onConnected: async (result) => {
        startSession(result.identity, result.signer, { kind: "nip46" });
        message("Signer remoto connesso.");
      },
    });
  } catch {
    message("Caricamento non riuscito.");
  } finally {
    remoteLoginLoading = false;
    button.disabled = false;
  }
};
// A person tapping a destination (rail, dock, brand, Orbit) asks for it fresh; browser Back/Forward and
// deep links go through the same handler programmatically and must keep the list as it was.
let personNavigated = false;
document.addEventListener(
  "click",
  (event) => {
    if (!event.isTrusted || !event.target.closest?.(".nav, [data-go]")) return;
    personNavigated = true;
    setTimeout(() => (personNavigated = false), 600);
  },
  true,
);
document.querySelectorAll(".nav").forEach(
  (b) =>
    (b.onclick = () => {
      if (b.dataset.view === "me") {
        if (!pubkey) return message("Connetti la tua identità.");
        openProfile(pubkey);
        return;
      }
      const targetView = b.dataset.view === "global" ? homeFeedMode() : b.dataset.view;
      const returningFromThread =
        selected === "thread" &&
        threadOrigin &&
        (b.dataset.view === "global" || targetView === threadOrigin.view);
      const nextView = returningFromThread ? threadOrigin.view : targetView;
      const sameView = selected === nextView;
      selected = nextView;
      socialId = "";
      setRoute(selected);
      if (returningFromThread) {
        visibleLimit = Math.max(40, threadOrigin.visibleLimit || 40);
        pendingScrollRestore = threadOrigin.scrollY;
        pageSkipScroll.add(selected);
        threadOrigin = null;
      } else {
        if (selected !== "thread") threadOrigin = null;
        resetFeedPagination();
        if (personNavigated) refreshTimeline(selected);
      }
      if (profileSub) {
        profileSub.close();
        profileSub = null;
      }
      if (threadSub) {
        threadSub.close();
        threadSub = null;
      }
      if (searchSub) {
        searchSub.close();
        searchSub = null;
      }
      if (selected === "bookmarks") loadBookmarks();
      document
        .querySelectorAll(".nav")
        .forEach((n) => n.classList.toggle("active", n === b));
      render();
      // Tapping the page you are already on means "take me to the top" (a view change scrolls by itself).
      if (personNavigated && sameView && !returningFromThread) scrollToTop();
    }),
);
render();
function startGlobalFeed() {
  globalSub?.close();
  globalSub = pool.subscribeMany(
    feedRelay ? [feedRelay] : relays,
    { kinds: [1,1068], limit: 50 },
    {
      onevent(e) {
        receiveNote(e);
      },
      oneose() {
        relaysReady = true;
        feedGate.endOfStoredEvents();
        orbit.render();
        drawNotes();
      },
    },
  );
}
startGlobalFeed();
async function sendEvent(kind, tags, content) {
  if (!pubkey) {
    message("Connetti prima un’estensione Nostr.");
    return false;
  }
  try {
    const identity = pubkey;
    const ev = await getSigner().signEvent({
      kind,
      created_at: Math.floor(Date.now() / 1000),
      tags,
      content,
      pubkey: identity,
    });
    if (pubkey !== identity || ev.pubkey !== identity || !verifyEvent(ev))
      throw new Error("Sessione cambiata");
    const destinations = await directory.destinations(ev);
    if (pubkey !== identity) throw new Error("Sessione cambiata.");
    await publishRouted(destinations, ev);
    return ev;
  } catch {
    message("Operazione non riuscita: controlla estensione e relay.");
    return false;
  }
}
const interactionPending = new Set();
async function interact(kind, n, content, extraTags = []) {
  if (!n || !pubkey) return message("Connetti la tua identità.");
  const key = kind + ":" + n.id;
  if (interactionPending.has(key)) return;
  interactionPending.add(key);
  const identity = pubkey;
  try {
    const candidates = await pool.querySync(
      [...new Set([...relays, ...directory.relaysFor(identity, "write")])],
      { kinds: [kind], authors: [identity], "#e": [n.id], limit: 100 },
    );
    for (const e of candidates) stats.ingest(e);
    if (candidates.length) {
      const deletes = await pool.querySync(relays, {
        kinds: [5],
        authors: [identity],
        "#e": candidates.map((e) => e.id),
        limit: 100,
      });
      deletes.forEach((e) => stats.ingest(e));
    }
    if (identity !== pubkey) return;
    let own = stats.own(n.id, identity, kind);
    // The heart removes whatever reaction you left; an emoji only toggles itself.
    if (kind === 7 && content !== "+") own = own.filter((e) => e.content === content);
    const event = own.length
      ? await sendEvent(
          5,
          [...own.map((e) => ["e", e.id]), ["k", String(kind)]],
          "",
        )
      : await sendEvent(
          kind,
          [
            ["e", n.id],
            ["p", n.pubkey],
            ["k", String(n.kind)],
            ...extraTags,
          ],
          content,
        );
    if (event) {
      stats.ingest(event);
      if (!own.length && kind === 7)
        feedback.celebrate(
          "like",
          document.querySelector(`[data-like="${n.id}"]`),
        );
      message(
        own.length ? "Interazione annullata." : "Interazione pubblicata.",
      );
    }
  } catch {
    message("Interazione non riuscita.");
  } finally {
    interactionPending.delete(key);
    updateStats();
  }
}
async function toggleFollow(author) {
  if (author === pubkey) return message("Questo è il tuo profilo.");
  if (!pubkey) return message("Connetti prima un’estensione Nostr.");
  if (!contactsReady)
    return message("Attendi il caricamento della lista seguiti.");
  const identity = pubkey;
  const next = new Set(follows);
  next.has(author) ? next.delete(author) : next.add(author);
  const tags = contactTags.filter((t) => t[0] !== "p" || next.has(t[1]));
  for (const p of next)
    if (!tags.some((t) => t[0] === "p" && t[1] === p)) tags.push(["p", p]);
  if (await sendEvent(3, tags, contactContent)) {
    if (identity !== pubkey) return;
    follows = next;
    trust.start(
      pubkey,
      [...follows].filter((key) => !blocked.has(key)),
      wotMinimum,
    );
    contactTags = tags;
    startFollowing();
    drawNotes();
    message("Lista seguiti aggiornata.");
  }
}
function loadFollows() {
  contactSub?.close();
  const identity = pubkey;
  let latest = 0;
  contactSub = pool.subscribeMany(
    relays,
    { kinds: [3], authors: [pubkey], limit: 1 },
    {
      onevent(e) {
        if (pubkey !== identity) return;
        if (e.created_at > latest) {
          latest = e.created_at;
          contactTags = e.tags;
          contactContent = e.content;
          follows = new Set(
            e.tags.filter((t) => t[0] === "p" && t[1]).map((t) => t[1]),
          );
          trust.start(
            pubkey,
            [...follows].filter((key) => !blocked.has(key)),
            wotMinimum,
          );
          drawNotes();
        }
      },
      oneose() {
        if (pubkey !== identity) return;
        contactsReady = true;
        trust.start(
          pubkey,
          [...follows].filter((key) => !blocked.has(key)),
          wotMinimum,
        );
        startFollowing();
        if (follows.size && selected === "global" && !userPickedFeed && (window.scrollY || 0) < 80) {
          selected = "following";
          resetFeedPagination();
          mountFeedControls();
          interfaceUI.page(selected);
          drawNotes();
        }
      },
    },
  );
}

function receiveNote(e, { draw = true } = {}) {
  if (e.kind === 5) {
    store.put(e);
    return;
  }
  if (!store.put(e) && !store.get(e.id)) return;
  if (selected === "thread") thread.remember(e);
  if (!notes.has(e.id)) {
    notes.set(e.id, e);
    if (notes.size > 4000) {
      for (const oldId of notes.keys()) {
        if (oldId === e.id || feedGate.isPinned(oldId)) continue;
        notes.delete(oldId);
        if (notes.size <= 4000) break;
      }
    }
    fetchProfile(e.pubkey);
    orbit.record(e.created_at);
    if (draw) {
      drawNotes();
      scheduleHomePending();
    }
  }
}
async function fetchProfile(key) {
  return profileCache.request(key);
}
function profileChanged(key, profile) {
  if (key === pubkey) {
    document.querySelector("#login").dataset.userContent = "";
    labelButton(document.querySelector("#login"), "profile", profileName(key, profile));
    interfaceUI.syncAccount();
    const me = document.querySelector(".composer .avatar.me");
    if (me) me.innerHTML = composerAvatar();
  }
  const event = profileCache.events.get(key);
  if (event) store.put(event);
  // A remembered account's name and picture may arrive while the account menu is open.
  if (accountMenu?.isOpen() && loadAccounts().some((a) => a.identity === key)) accountMenu.refresh();
  document.querySelectorAll(`[data-profile-name="${key}"]`).forEach((el) => { if (el.textContent !== profileName(key, profile)) el.textContent = profileName(key, profile); });
  cards?.refresh();
  orbit.refresh();
  if (
    selected === "profile" &&
    profileKey === key &&
    !document.querySelector("#note")?.value
  )
    renderExplore();
  else if (
    selected === "settings" &&
    settingsTab === "account" &&
    pubkey === key &&
    !document.querySelector("#profile-form")?.dataset.dirty
  )
    paintSettings();
  else if (selected === "messages") messagesPage.refresh();
  else if (
    !GATED_VIEWS.has(selected) ||
    lastRenderedItems.some(
      (n) => n.pubkey === key || quotedIds(n).some((id) => store.get(id)?.pubkey === key),
    )
  )
    drawNotes();
}
async function startFollowing() {
  const token = ++followingGeneration;
  followingSub?.close();
  followingSub = null;
  const identity = pubkey;
  if (!follows.size) return;
  try {
    const requests = await directory.followingRequests([...follows]);
    if (identity !== pubkey || token !== followingGeneration) return;
    followingSub = pool.subscribeMap(requests, {
      onevent: receiveNote,
      oneose() {
        feedGate.endOfStoredEvents();
        drawNotes();
      },
    });
  } catch {
    message("Impossibile caricare i relay dei seguiti.");
  }
}
function profileTabsMarkup() {
  return `<div class="feed-mode-tabs profile-tabs" role="tablist" aria-label="Contenuti del profilo">${PROFILE_TABS.map(
    ([id, label]) => `<button type="button" role="tab" data-profile-tab="${id}" aria-selected="${id === profileTab}" tabindex="${id === profileTab ? 0 : -1}">${label}</button>`,
  ).join("")}</div>`;
}
function renderExplore() {
  interfaceUI.page(selected);
  const isProfile = selected === "profile",
    isThread = selected === "thread",
    isBookmarks = selected === "bookmarks";
  const p = profiles.get(profileKey) || {};
  content.innerHTML = `${
    isProfile
      ? `<div class="panel profile-panel">${profileDetails(profileKey, p, `${profileKey === pubkey ? `<div class="profile-actions"><button type="button" class="primary" id="profile-edit">Modifica profilo</button><details class="note-more profile-more"><summary aria-label="Altre azioni del profilo" title="Altre azioni">${icon("more", 20)}</summary><div class="note-menu"><button type="button" id="copy-profile-key">${icon("copy")}<span class="button-label">Copia identità pubblica</span></button>${typeof p.nip05 === "string" && p.nip05 ? `<button type="button" id="verify-nip05">${icon("check")}<span class="button-label">Verifica identificativo</span></button>` : ""}</div></details></div>` : `<div class="profile-actions"><button type="button" id="profile-follow" class="${follows.has(profileKey) ? "outline" : "primary"}" aria-pressed="${follows.has(profileKey)}">${follows.has(profileKey) ? "Smetti di seguire" : "Segui"}</button><button type="button" data-profile-person="dm">Messaggio</button><button type="button" id="profile-zap">Invia zap</button><details class="note-more profile-more"><summary aria-label="Altre azioni del profilo" title="Altre azioni">${icon("more", 20)}</summary><div class="note-menu"><button type="button" data-profile-person="mute">${icon("mute")}<span class="button-label">${muted.has(profileKey) ? "Riattiva" : "Silenzia"}</span></button><button type="button" data-profile-person="block">${icon("delete")}<span class="button-label">${blocked.has(profileKey) ? "Sblocca" : "Blocca"}</span></button><button type="button" id="copy-profile-key">${icon("copy")}<span class="button-label">Copia identità pubblica</span></button>${typeof p.nip05 === "string" && p.nip05 ? `<button type="button" id="verify-nip05">${icon("check")}<span class="button-label">Verifica identificativo</span></button>` : ""}</div></details></div>`}`)}<div class="profile-counters"><button id="profile-followers">Follower <strong id="follower-count">…</strong></button><button id="profile-follows">Seguiti <strong id="following-count">…</strong></button></div><p class="search-help" id="profile-count-coverage">Conteggio dai relay selezionati, salvato per un’ora. La copertura può essere parziale.</p></div>`
      : isThread
        ? ""
        : isBookmarks
          ? `<p class="search-help">${pubkey ? "Qui trovi i tuoi salvati: quelli fatti con OUTKAST e quelli delle altre app Nostr." : "Qui trovi i salvati di questo browser. Connetti la tua identità per importare anche quelli delle altre app Nostr."}</p>`
        : `<form id="search-form" role="search"><label><span class="sr-only">Tipo</span><select id="search-kind">${Object.entries(
            {
              all: "Tutti",
              notes: "Note",
              people: "Persone",
              articles: "Articoli",
              polls: "Sondaggi",
              communities: "Community",
            },
          )
            .map(
              ([v, label]) =>
                `<option value="${v}" ${v === searchKind ? "selected" : ""}>${label}</option>`,
            )
            .join(
              "",
            )}</select></label><input id="search-input" placeholder="Cerca nome, nome@dominio, #hashtag o riferimenti Nostr" value="${escape(searchTerm)}"><button>Cerca</button></form><p class="search-help">Ricerca NIP-50 sui relay configurati che la supportano, con filtro locale sui risultati. Puoi aprire anche profili ed eventi.</p>`
  }<div class="composer"><div class="avatar me" aria-hidden="true">${composerAvatar()}</div><div class="compose-body"><button type="button" id="reply-label" hidden></button><textarea id="note" placeholder="Scrivi una nota o una risposta" rows="2"></textarea><div class="compose-actions"><span id="draft-status">Bozza locale</span><button id="publish">Pubblica</button></div></div></div>${isProfile ? profileTabsMarkup() : ""}<div id="search-results"></div><div id="feed"></div><div id="feed-sentinel" class="feed-sentinel" aria-live="polite" hidden></div>${isProfile ? '<div id="profile-articles" hidden></div>' : ""}`;
  bindFeedActions(document.querySelector("#feed"));
  composer.bind({ context: isThread ? "thread:" + threadId : null });
  if (isThread) {
    document.querySelector("#note").placeholder = "Scrivi una risposta";
    const box = document.createElement("section");
    box.id = "thread-composer";
    box.dataset.noteId = "thread-composer";
    content.querySelector(".composer").before(box);
    box.append(content.querySelector(".composer"));
  }
  if (isBookmarks) {
    const controls = document.createElement("div");
    controls.className = "message-controls";
    controls.innerHTML =
      '<button id="import-bookmarks">Importa dalle altre app</button><button id="publish-bookmarks">Aggiungi ai salvati pubblici Nostr</button><button id="manage-bookmarks">Gestisci note pubbliche e private</button><button id="manage-saved-refs">Gestisci articoli e community salvati</button>';
    content.prepend(controls);
    const importStatus = document.createElement("p");
    importStatus.id = "saved-import-status";
    importStatus.className = "search-help";
    importStatus.setAttribute("role", "status");
    controls.after(importStatus);
    const savedNode = document.createElement("div");
    savedNode.id = "saved-content";
    content.querySelector("#search-results").after(savedNode);
    drawSavedContent();
    importSavedWithStatus();
    document.querySelector("#manage-saved-refs").onclick = () =>
      manageList(10003, "a");
    document.querySelector("#manage-bookmarks").onclick = () =>
      manageList(10003, "e");
    document.querySelector("#import-bookmarks").onclick = async () => {
      if (!pubkey) return message("Connetti la tua identità.");
      await importSavedWithStatus({ includePrivate: true, force: true });
      drawNotes();
      drawSavedContent();
    };
    document.querySelector("#publish-bookmarks").onclick = () =>
      syncList(10003, "e", bookmarks, true);
  }
  if (isProfile) {
    document.querySelector("#copy-profile-key").onclick = async () => {
      try { await navigator.clipboard.writeText(nip19.npubEncode(profileKey)); message("Identità pubblica copiata."); } catch { message("Copia non disponibile in questo browser."); }
    };
    // Someone else's profile has follow/zap; your own has "Modifica profilo", which opens Settings → Account.
    const follow = document.querySelector("#profile-follow");
    if (follow) follow.onclick = () => toggleFollow(profileKey);
    const zapButton = document.querySelector("#profile-zap");
    if (zapButton) zapButton.onclick = () => zap(profileKey);
    const edit = document.querySelector("#profile-edit");
    if (edit) edit.onclick = () => {
      settingsTab = "account";
      document.querySelector('.nav[data-view="settings"]')?.click();
    };
    document.querySelector("#profile-follows").onclick = () =>
      showConnections(profileKey, "following");
    document.querySelector("#profile-followers").onclick = () =>
      showConnections(profileKey, "followers");
    document
      .querySelectorAll("[data-profile-person]")
      .forEach(
        (b) =>
          (b.onclick = () => personAction(b.dataset.profilePerson, profileKey)),
      );
    updateProfileCounts();
    const tabs = document.querySelector(".profile-tabs");
    tabs.addEventListener("click", (e) => {
      const tab = e.target.closest("[data-profile-tab]");
      if (tab) selectProfileTab(tab.dataset.profileTab);
    });
    tabs.addEventListener("keydown", (e) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
      const ids = PROFILE_TABS.map(([id]) => id);
      const at = ids.indexOf(profileTab);
      const next = e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : (at + (e.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length;
      e.preventDefault();
      selectProfileTab(ids[next], true);
    });
    paintProfileTabs();
    document
      .querySelector("#verify-nip05")
      ?.addEventListener("click", async (e) => {
        const key = profileKey,
          value = p.nip05;
        const trigger = e.currentTarget;
        trigger.disabled = true;
        const valid = await profileDiscovery.verify(value, key);
        if (selected === "profile" && profileKey === key) {
          const status = document.querySelector("#nip05-status");
          if (status)
            status.textContent = valid
              ? " Identificativo corrispondente alla chiave"
              : " Non verificato o non raggiungibile";
          trigger.disabled = false;
        }
      });
  } else if (!isThread && !isBookmarks) {
    mountSearchControls(content);
    document.querySelector("#search-form").onsubmit = async (e) => {
      e.preventDefault();
      const q = document.querySelector("#search-input").value.trim();
      try {
        const decoded = nip19.decode(q.replace(/^nostr:/, ""));
        if (
          decoded.type === "naddr" &&
          [30023, 34550].includes(decoded.data.kind)
        ) {
          openSocial(
            decoded.data.kind === 30023 ? "article" : "community",
            q.replace(/^nostr:/, ""),
          );
          return;
        }
        if (decoded.type === "note") {
          openEvent(decoded.data);
          return;
        }
        if (decoded.type === "nevent") {
          openEvent(decoded.data.id);
          return;
        }
        if (decoded.type === "npub") {
          openProfile(decoded.data);
          return;
        }
        if (decoded.type === "nprofile") {
          openProfile(decoded.data.pubkey);
          return;
        }
      } catch {}
      if (/^[a-z0-9._-]+@[^\s:@/]+$/i.test(q)) {
        try {
          const result = await profileDiscovery.resolve(q);
          openProfile(result.pubkey, result.relays);
          return;
        } catch (err) {
          message(err.message);
          return;
        }
      }
      const token = ++searchGeneration;
      searchKind = document.querySelector("#search-kind").value;
      const kinds = { all:[0,1,6,30023,1068,34550], notes:[1,6,1068], people:[0], articles:[30023], polls:[1068], communities:[34550] }[searchKind];
      let plan;
      try {
        plan = await compileSearch(q, { kinds, resolvePerson, getProfile: (key) => profiles.get(key),
          getEvent: async (id) => store.get(id) || (await pool.querySync(relays, { ids:[id], limit:1 }))[0],
          getList: async (value) => {
            let ptr;
            try { const decoded = nip19.decode(value.replace(/^nostr:/,"")); if (decoded.type === "naddr" && decoded.data.kind === 30000) ptr = decoded.data; } catch {}
            if (!ptr) { const split = value.lastIndexOf("/"); const author = split > 0 ? await resolvePerson(value.slice(0,split)) : pubkey; if (!author) throw new Error("Specifica autore/nome per la lista pubblica."); ptr = { pubkey: author, identifier: split > 0 ? value.slice(split+1) : value }; }
            const events = await pool.querySync(relays, { kinds:[30000], authors:[ptr.pubkey], "#d":[ptr.identifier], limit:10 });
            const list = events.sort((a,b) => b.created_at-a.created_at)[0]; if (!list) throw new Error("Lista pubblica non trovata."); return list.tags.filter((t) => t[0] === "p").map((t) => t[1]);
          }, counts: (id) => ({...stats.counts(id), zaps:Number(zapValidator.total({ eventId:id }).millisats)/1000}),
          verified: verifiedIdentity, follows: () => follows, trusted: () => trust.graph.trusted,
        });
      } catch(error) { message(error.message); return; }
      if (token !== searchGeneration || selected !== "discover") return;
      searchTerm = q; searchPlan = plan; palette.remember(q);
      resetFeedPagination();
      searchSub?.close(); searchPager?.reset(); searchResults.clear(); searchCandidateIds.clear();
      const receive = (event) => {
        if (token !== searchGeneration) return;
        store.put(event);
        searchCandidateIds.add(event.id);
        searchPager?.remember(event);
        fetchProfile(event.pubkey);
        if ([1,6,1068].includes(event.kind)) receiveNote(event);
        else {
          searchResults.set(event.id, event);
          drawSearchResults();
        }
      };
      const pagers = plan.filters.map((filter) => createPager({ pool, getRelays: () => relays, filter, onEvent: receive }));
      searchPager = { remember: (e) => pagers.forEach((p) => p.remember(e)), reset: () => pagers.forEach((p) => p.reset()),
        more: async () => { const results = await Promise.all(pagers.map((p) => p.more())); return { events:results.flatMap((r) => r.events), failures:results.flatMap((r) => r.failures), hasMore:results.some((r) => r.hasMore), boundaryLimited:results.some((r) => r.boundaryLimited) }; } };
      const subs = plan.filters.map((filter) => pool.subscribeMany(relays, { ...filter, limit:100 }, { onevent:receive }));
      searchSub = { close: () => subs.forEach((sub) => sub.close()) };
      drawSearchResults();
      drawNotes();
    };
  }
  drawNotes();
}
function openSearch(query) {
  selected = "discover";
  searchTerm = query;
  socialId = "";
  setRoute("discover");
  render();
  const input = document.querySelector("#search-input");
  if (!input) return;
  input.value = query;
  document.querySelector("#search-form")?.requestSubmit();
}
function goBack() {
  if (history.state?.outkastThread || history.length > 1) history.back();
  else document.querySelector('.nav[data-view="global"]').click();
}
function openProfile(key, hints = []) {
  if (!/^[a-f0-9]{64}$/.test(key)) return;
  if (!(selected === "profile" && profileKey === key)) {
    profileTab = "notes";
    profileReposts.clear();
    profileArticles.clear();
    profileSubFamily = "";
  }
  profileKey = key;
  selected = "profile";
  setRoute("profile", key);
  document
    .querySelectorAll(".nav")
    .forEach((n) => n.classList.remove("active"));
  if (profileSub) profileSub.close();
  fetchProfile(key);
  profileGraph.watch(key, 500, { followers: false });
  void followerCounts.request(key);
  directory
    .load([key])
    .then(() => {
      if (selected !== "profile" || profileKey !== key) return;
      profileRelays = [...new Set([...hints, ...directory.relaysFor(key, "write")])];
      profileSubFamily = "";
      subscribeProfile();
    })
    .catch(() => message("Relay del profilo non disponibili."));
  render();
}
// Notes, replies and media all come from the person's short notes; reposts and articles are their own kinds
// and are only requested once their tab is opened.
function subscribeProfile() {
  if (selected !== "profile" || !profileKey || !profileRelays.length) return;
  const family = profileTab === "reposts" || profileTab === "articles" ? profileTab : "notes";
  if (family === profileSubFamily && profileSub) return;
  profileSubFamily = family;
  profileSub?.close();
  const key = profileKey;
  const filter =
    family === "reposts" ? { kinds: [6, 16], authors: [key], limit: 100 }
    : family === "articles" ? { kinds: [30023], authors: [key], limit: 60 }
    : { kinds: [1], authors: [key], limit: 200 };
  profileSub = pool.subscribeMany(profileRelays, filter, { onevent: (event) => receiveProfileEvent(event, key) });
}
function receiveProfileEvent(event, key) {
  if (selected !== "profile" || profileKey !== key) return;
  if (event.kind === 30023) {
    if (!store.put(event) && !store.get(event.id)) return;
    const address = contentRef(event);
    const held = profileArticles.get(address);
    if (!held || event.created_at > held.created_at) profileArticles.set(address, event);
    drawProfileArticles();
  } else if (event.kind === 6 || event.kind === 16) receiveRepost(event, key);
  else receiveNote(event);
}
let repostLookups = new Set(),
  repostTimer = null;
function receiveRepost(repost, key) {
  if (repost.pubkey !== key || (!store.put(repost) && !store.get(repost.id))) return;
  const target = repostTarget(repost);
  if (!target) return;
  profileReposts.set(target.id, Math.max(profileReposts.get(target.id) || 0, repost.created_at));
  if (target.embedded && verifyNostrEvent(target.embedded)) receiveNote(target.embedded);
  else if (!notes.has(target.id)) {
    // No usable copy inside the repost: ask the relays for the original, in one batch.
    repostLookups.add(target.id);
    clearTimeout(repostTimer);
    repostTimer = setTimeout(() => {
      const ids = [...repostLookups];
      repostLookups = new Set();
      for (let i = 0; i < ids.length; i += 100) {
        const part = ids.slice(i, i + 100);
        const sub = pool.subscribeMany([...new Set([...profileRelays, ...relays])], { ids: part, limit: part.length }, {
          onevent: (event) => { if (selected === "profile") receiveNote(event); },
          oneose: () => sub.close(),
        });
      }
    }, 200);
  }
  drawNotes();
}
function drawProfileArticles() {
  const node = document.querySelector("#profile-articles");
  if (!node || selected !== "profile" || profileTab !== "articles") return;
  const articles = latestArticles([...profileArticles.values()]).filter((e) => store.visible(e) && !hiddenByPreferences(e));
  node.innerHTML = articles.length
    ? articles
        .map((e) => {
          const a = articleSummary(e);
          const cover = publicNetworkUrl(a.image);
          return `<article class="note social-card profile-article" data-note-id="${e.id}"><div class="note-body">${cover ? `<img class="article-cover" data-avatar-src="${escape(cover)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}<h3 data-user-content>${escape(a.title)}</h3>${a.summary ? `<p data-user-content>${escape(a.summary)}</p>` : ""}<small class="social-byline">${new Date(a.publishedAt * 1000).toLocaleDateString(getLocale())}</small><button type="button" data-profile-article="${e.id}">Leggi l’articolo</button></div></article>`;
        })
        .join("")
    : '<div class="empty feed-empty"><strong>Nessun articolo trovato.</strong><p>I relay consultati non ne hanno restituiti.</p></div>';
  node.querySelectorAll("[data-profile-article]").forEach((b) => {
    b.onclick = () => {
      const e = [...profileArticles.values()].find((x) => x.id === b.dataset.profileArticle);
      if (e) openSocial("article", nip19.naddrEncode({ kind: 30023, pubkey: e.pubkey, identifier: e.tags.find((t) => t[0] === "d")?.[1] || "" }));
    };
  });
}
function paintProfileTabs() {
  const bar = document.querySelector(".profile-tabs");
  if (!bar) return;
  bar.querySelectorAll("[role=tab]").forEach((tab) => {
    const on = tab.dataset.profileTab === profileTab;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
  });
  const articles = profileTab === "articles";
  const feedNode = document.querySelector("#feed"),
    articleNode = document.querySelector("#profile-articles");
  if (feedNode) feedNode.hidden = articles;
  if (articleNode) articleNode.hidden = !articles;
  if (articles) drawProfileArticles();
  else drawNotesNow();
}
function selectProfileTab(id, focus = false) {
  if (!isProfileTab(id) || id === profileTab) return;
  profileTab = id;
  resetFeedPagination();
  subscribeProfile();
  paintProfileTabs();
  if (focus) document.querySelector(`.profile-tabs [data-profile-tab="${id}"]`)?.focus();
}

let settingsTab = "appearance";
const SETTINGS_TABS = [
  ["appearance", "Aspetto"],
  ["filters", "Filtri"],
  ["preferences", "Preferenze"],
  ["media", "Relay e media"],
  ["privacy", "Privacy"],
  ["account", "Account"],
  ["console", "Console"],
];
function renderSettings() {
  content.innerHTML = `<div class="feed-mode-tabs settings-tabs" role="tablist" aria-label="Impostazioni">${SETTINGS_TABS.map(([id, label]) => `<button type="button" role="tab" id="settings-tab-${id}" data-settings-tab="${id}" aria-selected="${id === settingsTab}" aria-controls="settings-panel" tabindex="${id === settingsTab ? 0 : -1}">${label}</button>`).join("")}</div><div id="settings-panel" role="tabpanel" tabindex="-1"></div>`;
  const tabs = content.querySelector(".settings-tabs");
  const select = (id, focus = false) => {
    settingsTab = id;
    tabs.querySelectorAll("[role=tab]").forEach((tab) => {
      const on = tab.dataset.settingsTab === id;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
      if (on && focus) tab.focus();
    });
    paintSettings();
  };
  tabs.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-settings-tab]");
    if (tab) select(tab.dataset.settingsTab);
  });
  tabs.addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    const ids = SETTINGS_TABS.map(([id]) => id);
    const at = ids.indexOf(settingsTab);
    const next = e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : (at + (e.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length;
    e.preventDefault();
    select(ids[next], true);
  });
  content.querySelector("#settings-panel").addEventListener("settings-reset", () => paintSettings());
  paintSettings();
}
// The settings sections are a page few people open per session: they load on first use, not at startup.
let settingsSections = null;
async function paintSettings() {
  const host = content.querySelector("#settings-panel");
  if (!host) return;
  const tab = settingsTab;
  let sections = null;
  if (tab !== "account") {
    try {
      sections = await (settingsSections ||= import("../ui/settings-sections.js"));
    } catch {
      settingsSections = null;
      return message("Caricamento non riuscito.");
    }
    // Somebody may have changed tab, or left the settings, while the sections were loading.
    if (!host.isConnected || tab !== settingsTab) return;
  }
  host.replaceChildren();
  const { appearanceSection, filtersSection, preferencesSection, privacySection, consoleSection, mediaSection } = sections || {};
  const deps = { message };
  if (settingsTab === "appearance") host.append(appearanceSection(deps));
  else if (settingsTab === "filters") {
    host.append(filtersSection(deps));
    mountMutedPeople(host);
  } else if (settingsTab === "preferences") {
    host.append(preferencesSection(deps));
    mountExperienceSettings(host);
  } else if (settingsTab === "media") host.append(mediaSection(deps));
  else if (settingsTab === "privacy")
    host.append(
      privacySection({
        ...deps,
        privacy: { enabled: privacyEnabled, set: (name, on) => {
          setPrivacy(name, on);
          if (name === "zap-verification" && on) for (const event of store.events.values()) if (event.kind === 9735) validateZap(event);
        } },
        onClearProfiles: () => { try { localStorage.removeItem("outkast-public-profiles-v2"); } catch {} },
      }),
    );
  else if (settingsTab === "account") mountAccountSettings(host);
  else
    host.append(
      consoleSection({
        ...deps,
        diagnostics: () => ({ store, pool, profiles, notesCount: notes.size }),
      }),
    );
}
function mountMutedPeople(host) {
  const owner = pubkey || "guest";
  const section = document.createElement("section");
  section.className = "panel settings-card";
  section.innerHTML = `<h3>Autori nascosti</h3><p class="settings-hint">Silenziare nasconde i contenuti pubblici di un autore senza bloccare i suoi messaggi. La lista è salvata in questo browser.</p><div class="message-controls"><button id="import-mutes">Importa silenziati pubblici</button><button id="publish-mutes">Aggiungi alla lista pubblica Nostr</button><button id="manage-mutes">Gestisci pubblici e privati</button></div><p class="settings-hint">La pubblicazione rende visibili gli autori silenziati. Gli elementi privati delle liste esistenti vengono conservati.</p><div id="muted-list">${[...muted].map((key) => `<div class="muted-entry"><span data-user-content>${escape(profileName(key, profiles.get(key)))}</span><button data-unmute="${key}">Mostra</button></div>`).join("") || '<div class="empty">Nessun autore nascosto.</div>'}</div><h3>Persone bloccate</h3><p class="settings-hint">Il blocco è locale a questa identità: nasconde contenuti e impedisce i DM in questo client.</p><div id="blocked-people">${[...blocked].map((key) => `<p><span data-user-content>${escape(profileName(key, profiles.get(key)))}</span> <button type="button" data-unblock="${key}">Sblocca</button></p>`).join("") || '<p class="settings-hint">Nessuna persona bloccata.</p>'}</div>`;
  host.append(section);
  section.querySelector("#manage-mutes").onclick = () => manageList(10000, "p");
  section.querySelector("#import-mutes").onclick = () => syncList(10000, "p", muted, false);
  section.querySelector("#publish-mutes").onclick = () => syncList(10000, "p", muted, true);
  section.querySelectorAll("[data-unmute]").forEach(
    (b) =>
      (b.onclick = () => {
        muted.delete(b.dataset.unmute);
        persistAccountList("muted", muted);
        paintSettings();
      }),
  );
  section.querySelectorAll("[data-unblock]").forEach(
    (b) =>
      (b.onclick = () => {
        blocked.delete(b.dataset.unblock);
        localStorage.setItem("outkast-blocked:" + owner, JSON.stringify([...blocked]));
        paintSettings();
      }),
  );
}
function mountAccountSettings(host) {
  const profile = profiles.get(pubkey) || {};
  const section = document.createElement("section");
  section.className = "panel settings-card";
  section.innerHTML = pubkey
    ? `<h3>Il tuo profilo</h3><p class="settings-hint">Le modifiche vengono pubblicate sui relay con la tua estensione Nostr. Compila solo ciò che vuoi mostrare: tutti i campi sono pubblici.</p><form id="profile-form" class="settings-form">${PROFILE_FIELDS.map(([key, label]) => `<label>${label}${key === "about" ? `<textarea name="${key}">${escape(typeof profile[key] === "string" ? profile[key] : "")}</textarea>` : `<input name="${key}" value="${escape(typeof profile[key] === "string" ? profile[key] : "")}">`}</label>`).join("")}<button>Salva profilo</button></form>`
    : '<h3>Il tuo profilo</h3><div class="empty">Connetti la tua identità per modificare il profilo.</div>';
  host.append(section);
  const form = section.querySelector("#profile-form");
  if (!form) return;
  const initial = Object.fromEntries(new FormData(form));
  const edited = new Set();
  form.oninput = (e) => {
    if (e.target.name) edited.add(e.target.name);
    form.dataset.dirty = "true";
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const identity = pubkey;
    let current;
    try {
      const found = await pool.querySync(relays, { kinds: [0], authors: [identity], limit: 1 });
      current = found.sort((a, b) => b.created_at - a.created_at)[0];
      current = current ? JSON.parse(current.content) : {};
    } catch {
      return message("Impossibile recuperare il profilo attuale.");
    }
    if (pubkey !== identity) return;
    const fields = Object.fromEntries(new FormData(form));
    const changed = Object.fromEntries(Object.entries(fields).filter(([key, value]) => edited.has(key) || value !== initial[key]));
    const updated = { ...current, ...changed };
    if (await sendEvent(0, [], JSON.stringify(updated))) {
      profiles.set(pubkey, cleanProfile(updated));
      delete form.dataset.dirty;
      message("Profilo pubblicato su almeno un relay.");
    }
  };
}

function openThread(id) {
  if (!/^[a-f0-9]{64}$/.test(id)) return;
  if (selected !== "thread") {
    const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
    if (GATED_VIEWS.has(selected))
      threadOrigin = { view: selected, scrollY, visibleLimit, focusNote: id };
    history.replaceState(
      { ...history.state, scrollY, focusNote: id },
      "",
      location.href,
    );
  }
  if (threadId !== id) collapsedBranches.clear();
  threadId = id;
  pendingThreadFocus = id;
  resetFeedPagination();
  selected = "thread";
  setRoute("thread", id);
  threadSub?.close();
  threadSub = null;
  thread
    .open(id)
    .then(() => {
      if (selected === "thread" && threadId === id) drawNotes();
    })
    .catch(() => message("Conversazione non disponibile."));
  document
    .querySelectorAll(".nav")
    .forEach((n) => n.classList.remove("active"));
  render();
}
function loadBookmarks() {
  const receive = (e) => {
    store.put(e);
    if (e.kind === 1) receiveNote(e);
    else {
      savedContents.set(e.id, e);
      drawSavedContent();
    }
  };
  const all = [...bookmarks];
  for (let i = 0; i < all.length; i += 100) {
    const ids = all.slice(i, i + 100);
    const sub = pool.subscribeMany(
      relays,
      { ids, kinds: [1, 1068, 30023, 34550], limit: ids.length },
      {
        onevent: receive,
        oneose() {
          sub.close();
        },
      },
    );
  }
  for (const address of savedRefs) {
    const [kind, key, ...identifier] = address.split(":");
    if (!["30023", "34550"].includes(kind) || !/^[a-f0-9]{64}$/.test(key))
      continue;
    const sub = pool.subscribeMany(
      relays,
      {
        kinds: [Number(kind)],
        authors: [key],
        "#d": [identifier.join(":")],
        limit: 1,
      },
      {
        onevent: receive,
        oneose() {
          sub.close();
        },
      },
    );
  }
}
let notificationRun = 0;
async function startNotifications() {
  const run = ++notificationRun;
  notificationsReady = new Promise((resolve) => {
    markNotificationsReady = resolve;
    setTimeout(resolve, 8000);
  });
  notificationSub?.close();
  notificationPager?.reset();
  notificationState.load();
  const identity = pubkey,
    epoch = signerEpoch;
  try {
    const [{ notificationFilters, createNotificationWindow, OWN_NOTES_LOOKUP, notificationExtras }] = await Promise.all([
      import("../services/notification-feed.js"),
      directory.load([identity]),
    ]);
    if (identity !== pubkey || epoch !== signerEpoch || run !== notificationRun) return;
    const urls = [
      ...new Set([...relays, ...directory.relaysFor(identity, "read")]),
    ];
    const current = () => identity === pubkey && epoch === signerEpoch && run === notificationRun;
    const refresh = () => {
      updateBadges();
      if (selected === "notifications") notificationsPage.refresh();
    };
    const receive = (e) => {
      if (!current()) return;
      // The person's own events still count towards each filter's limit, so the window sees them too.
      notificationPager?.remember(e);
      if (e.pubkey === identity) return;
      store.put(e);
      notifications.set(e.id, e);
      fetchProfile(e.pubkey);
      if (e.kind === 9735) validateZap(e).then((zap) => { if (zap?.sender) fetchProfile(zap.sender); });
      refresh();
    };
    const baseFilters = notificationFilters(identity);
    notificationPager = createNotificationWindow({ pool, getRelays: () => urls, filters: baseFilters, onEvent: receive });
    const settle = (filters) => {
      if (!current()) return;
      notificationPager.settle(filters);
      if (filters === baseFilters) markNotificationsReady();
      refresh();
    };
    // Notifications go first in each relay's line: they are what people open the page for.
    const subscriptions = [pool.subscribeMany(urls, baseFilters, { onevent: receive, oneose: () => settle(baseFilters), priority: true })];
    notificationSub = { close: () => subscriptions.splice(0).forEach((sub) => sub.close()) };
    // Also from the big relays where many people publish, and zap receipts from the relays that tend to carry
    // them, when they are not already among the person's own. Live, like the stream above, but they do not decide
    // when the history counts as settled.
    const extras = notificationExtras(urls);
    const zapFilter = baseFilters.find((f) => f.kinds.includes(9735));
    try {
      if (extras.all.length)
        subscriptions.push(messagingPool.subscribeMany(extras.all, baseFilters, { onevent: receive, priority: true }));
      if (zapFilter && extras.zaps.length)
        subscriptions.push(messagingPool.subscribeMany(extras.zaps, zapFilter, { onevent: receive }));
    } catch {}
    // A relay that never answers must not keep the list provisional forever.
    setTimeout(() => settle(baseFilters), 15000);
    // Quotes that only carry a `q` tag reach us through the ids of our own recent notes, looked up afterwards so the
    // main stream is not held back by it.
    pool
      .querySync(urls, { kinds: [1, 1111], authors: [identity], limit: OWN_NOTES_LOOKUP })
      .then((own) => {
        if (!current() || !own.length) return;
        for (const e of own) ownNoteIds.add(e.id);
        refresh();
        const quoteFilter = notificationFilters(identity, own.map((e) => e.id)).at(-1);
        if (!quoteFilter["#q"]) return;
        notificationPager.addFilter(quoteFilter);
        subscriptions.push(pool.subscribeMany(urls, quoteFilter, { onevent: receive, oneose: () => settle([quoteFilter]) }));
        setTimeout(() => settle([quoteFilter]), 15000);
      })
      .catch(() => {});
  } catch {
    message("Notifiche non disponibili: riprova dopo la riconnessione.");
  }
}
// The feed's spam rules, for people outside one's follows and web of trust: replies from throwaway keys selling
// crypto "giveaways" reached the list once the big relays were also asked.
const notificationSpam = (e) =>
  spamAssessment(e, { trusted: follows.has(e.pubkey) || withinWeb(trust.graph, e.pubkey) }).hidden;
function notificationItems() {
  return [...notifications.values()].filter(
    (e) =>
      !store.isDeleted(e) &&
      !muted.has(e.pubkey) &&
      !blocked.has(e.pubkey) &&
      includeNotification(e, pubkey, undefined, { isMine: isOwnNote, isSpam: notificationSpam }) &&
      (e.kind !== 9735 || !!zapValidator.get(e.id)),
  );
}
// Only what the notifications list can show: older events may sit next to holes in other kinds.
function visibleNotifications() {
  const horizon = notificationPager?.horizon() ?? 0;
  return notificationItems().filter((e) => e.created_at >= horizon);
}
function updateBadges() {
  const n = document.querySelector("#notifications-badge"),
    m = document.querySelector("#messages-badge"),
    h = document.querySelector("#home-badge");
  if (h) h.textContent = homePending ? (homePending > 99 ? "99+" : String(homePending)) : "";
  if (n)
    n.textContent = pubkey
      ? notificationState.count(visibleNotifications()) || ""
      : "";
  if (m)
    m.textContent = pubkey
      ? chats
          .conversations()
          .filter((c) => !blocked.has(c.peer))
          .reduce((sum, c) => sum + c.unread, 0) || ""
      : "";
}
function renderNotifications() { notificationsPage.render(); }

function openEvent(id) {
  const cached = store.get(id);
  if (cached?.kind === 1) return openThread(id);
  if (cached?.kind === 1068) return openSocial("poll", id);
  if ([30023,34550].includes(cached?.kind)) return openSocial(cached.kind === 30023 ? "article" : "community", nip19.naddrEncode({ kind:cached.kind, pubkey:cached.pubkey, identifier:cached.tags.find((t) => t[0] === "d")?.[1] || "" }));
  const socialLookup = pool.subscribeMany(
    relays,
    { ids: [id], kinds: [1068, 30023, 34550], limit: 1 },
    {
      onevent(e) {
        const route = parseRoute(location.hash);
        if (route.page !== "thread" || route.id !== id) return;
        if (e.kind === 1068) openSocial("poll", e.id);
        else
          openSocial(
            e.kind === 30023 ? "article" : "community",
            nip19.naddrEncode({
              kind: e.kind,
              pubkey: e.pubkey,
              identifier: e.tags.find((t) => t[0] === "d")?.[1] || "",
            }),
          );
      },
      oneose() {
        socialLookup.close();
      },
    },
  );

  const request = pool.subscribeMany(
    relays,
    { ids: [id], kinds: [1], limit: 1 },
    {
      onevent: receiveNote,
      oneose() {
        request.close();
      },
    },
  );
  openThread(id);
}
function renderMessages() { messagesPage.render(); }
function drawMessages() { messagesPage.refresh(); updateBadges(); }

function renderNwc() {
  content.innerHTML = `<div class="feed-head"><h2>Nostr Wallet Connect</h2></div><p class="search-help">Collega un wallet esterno. La connessione resta solo nella memoria di questa scheda.</p><form id="nwc-connect" class="settings-form"><label>Connessione NWC<input id="nwc-uri" type="password" autocomplete="off" required placeholder="nostr+walletconnect://…"></label><button>Collega</button></form><p class="search-help" id="nwc-state">${nwc.connected ? "Wallet collegato" : "Nessun wallet collegato"}</p><button id="nwc-disconnect">Scollega</button><form id="nwc-pay" class="settings-form"><label>Fattura BOLT11<textarea id="nwc-invoice" required></textarea></label><p id="nwc-invoice-details" class="search-help" role="status"></p><p class="search-help">Controlla importo e destinatario nel wallet. Il pulsante invia una richiesta di pagamento reale.</p><button ${nwc.connected ? "" : "disabled"}>Paga fattura</button></form><p id="nwc-result" class="status-line" role="status"></p>`;
  document.querySelector("#nwc-connect").onsubmit = (e) => {
    e.preventDefault();
    try {
      nwc.connect(document.querySelector("#nwc-uri").value.trim());
      renderNwc();
      message("NWC collegato.");
    } catch (err) {
      message(err.message);
    }
  };
  document.querySelector("#nwc-disconnect").onclick = () => {
    nwc.disconnect();
    renderNwc();
  };
  document.querySelector("#nwc-invoice").oninput = (e) => {
    const details = document.querySelector("#nwc-invoice-details");
    try {
      const invoice = inspectInvoice(e.target.value);
      details.textContent = `Importo: ${invoice.sats} sat. Scadenza: ${new Date(invoice.expires * 1000).toLocaleString(getLocale())}`;
    } catch (err) {
      details.textContent = e.target.value ? err.message : "";
    }
  };
  document.querySelector("#nwc-pay").onsubmit = async (e) => {
    e.preventDefault();
    const button = e.submitter;
    button.disabled = true;
    const result = document.querySelector("#nwc-result");
    const show = (text, failed = false) => {
      result.classList.toggle("is-error", failed);
      result.setAttribute("role", failed ? "alert" : "status");
      result.textContent = text;
    };
    show("Richiesta in corso…");
    try {
      await nwc.pay(document.querySelector("#nwc-invoice").value.trim());
      show("Pagamento confermato dal wallet.");
    } catch (err) {
      show(err.message, true);
    } finally {
      button.disabled = false;
    }
  };
}

async function loadMore(items) {
  if (loadingMore || feedExhausted) return;
  const epoch = feedLoadEpoch,
    view = selected;
  loadingMore = true;
  updateFeedSentinel();
  let addedVisible = 0;
  try {
    if (view === "bookmarks") {
      if (lastHasMoreLocal) {
        visibleLimit += 40;
        addedVisible = 1;
        drawNotesNow();
      } else {
        feedExhausted = true;
      }
      return;
    }
    if (view === "discover" && searchTerm) {
      visibleLimit += 40;
      const result = await searchPager?.more();
      if (epoch !== feedLoadEpoch) return;
      addedVisible = result?.events?.length || 0;
      if (!result?.hasMore && !addedVisible) feedExhausted = true;
      drawSearchResults();
      drawNotesNow();
      if (result?.boundaryLimited)
        message(
          "Un relay limita gli eventi allo stesso timestamp: lo storico potrebbe essere parziale.",
        );
      return;
    }
    if (view === "profile" && profileTab === "reposts") {
      if (lastHasMoreLocal) {
        visibleLimit += 40;
        addedVisible = 1;
        drawNotesNow();
        return;
      }
      const oldest = Math.min(
        ...items.map((e) => profileReposts.get(e.id) || Infinity),
      );
      const until =
        feedCursor !== null
          ? feedCursor
          : (Number.isFinite(oldest) ? oldest : Math.floor(Date.now() / 1000)) -
            1;
      const key = profileKey;
      const older = await pool.querySync(directory.relaysFor(key, "write"), {
        kinds: [6, 16],
        authors: [key],
        until,
        limit: 100,
      });
      if (epoch !== feedLoadEpoch) return;
      if (!older.length) {
        feedExhausted = true;
        return;
      }
      feedCursor = Math.min(...older.map((e) => e.created_at)) - 1;
      older.forEach((event) => receiveRepost(event, key));
      visibleLimit += 40;
      addedVisible = older.length;
      drawNotesNow();
      return;
    }
    if (view === "thread") {
      const until =
        feedCursor !== null
          ? feedCursor
          : items.length
            ? Math.min(...items.map((e) => e.created_at)) - 1
            : Math.floor(Date.now() / 1000);
      visibleLimit += 40;
      const res = await thread.more(until);
      if (epoch !== feedLoadEpoch) return;
      if (res?.oldest != null) feedCursor = res.oldest - 1;
      if (!res?.fetched) feedExhausted = true;
      addedVisible = res?.added || 0;
      drawNotesNow();
      return;
    }
    if (GATED_VIEWS.has(view)) {
      const key = gateKey(view);
      if (!feedGate.isFrozen(key) && items.length) feedGate.freeze(key);
      const buffered = feedGate.more(key, timelineNotes(view), 40);
      if (buffered.length) {
        visibleLimit += buffered.length;
        addedVisible += buffered.length;
        drawNotesNow();
        return;
      }
      if (view === "following" && !follows.size) {
        feedExhausted = true;
        return;
      }
      if (view === "wot" && !trust.graph.second.size) {
        feedExhausted = true;
        return;
      }
      const oldestItem = items.length
        ? Math.min(...items.map((e) => e.created_at))
        : Math.floor(Date.now() / 1000);
      let until = feedCursor !== null ? feedCursor : oldestItem - 1;
      const followingToken = followingGeneration,
        identity = pubkey;
      for (let round = 0; round < 3; round++) {
        if (
          view === "trending" &&
          until < Math.floor(Date.now() / 1000) - trendingHours * 3600
        ) {
          feedExhausted = true;
          break;
        }
        let page;
        if (view === "following") {
          const requests = await directory.followingRequests([...follows]);
          if (
            epoch !== feedLoadEpoch ||
            followingToken !== followingGeneration ||
            identity !== pubkey
          )
            return;
          const pages = await Promise.all(
            requests.map((r) => pool.querySync([r.url], { ...r.filter, until })),
          );
          if (
            epoch !== feedLoadEpoch ||
            followingToken !== followingGeneration ||
            identity !== pubkey
          )
            return;
          page = pages.flat();
        } else {
          const filter = { kinds: [1, 1068], until, limit: 100 };
          if (view === "wot")
            filter.authors = [...trust.graph.second].slice(0, 1000);
          if (["global", "trending"].includes(view) && pubkey && wotEnabled)
            filter.authors = [...trust.graph.trusted].slice(0, 1000);
          page = await pool.querySync(
            view === "global" && feedRelay ? [feedRelay] : relays,
            filter,
          );
          if (epoch !== feedLoadEpoch) return;
        }
        if (!page.length) {
          feedExhausted = true;
          break;
        }
        until = Math.min(...page.map((e) => e.created_at)) - 1;
        feedCursor = until;
        for (const e of page) receiveNote(e, { draw: false });
        if (feedGate.isFrozen(key)) {
          const ranked = timelineNotes(view);
          const pulled = feedGate.more(
            key,
            ranked,
            Math.max(1, 40 - addedVisible),
          );
          let gained = pulled.length;
          if (!gained) {
            const ids = new Set(page.map((e) => e.id));
            gained = feedGate.append(
              key,
              ranked.filter((n) => ids.has(n.id)),
            );
          }
          if (gained) {
            visibleLimit += gained;
            addedVisible += gained;
          }
        } else {
          visibleLimit += 40;
          addedVisible += page.length;
        }
        if (addedVisible > 0) break;
      }
      drawNotesNow();
      return;
    }
    if (lastHasMoreLocal) {
      visibleLimit += 40;
      addedVisible = 1;
      drawNotesNow();
      return;
    }
    const oldestItem = items.length
      ? Math.min(...items.map((e) => e.created_at))
      : Math.floor(Date.now() / 1000);
    let until = feedCursor !== null ? feedCursor : oldestItem - 1;
    const beforeCount = items.length;
    visibleLimit += 40;
    for (let round = 0; round < 3; round++) {
      const filter = { kinds: [1, 1068], until, limit: 100 };
      if (view === "profile") filter.authors = [profileKey];
      const page = await pool.querySync(
        view === "profile" ? directory.relaysFor(profileKey, "write") : relays,
        filter,
      );
      if (epoch !== feedLoadEpoch) return;
      if (!page.length) {
        feedExhausted = true;
        break;
      }
      until = Math.min(...page.map((e) => e.created_at)) - 1;
      feedCursor = until;
      for (const e of page) receiveNote(e, { draw: false });
      drawNotesNow();
      if (lastRenderedItems.length > beforeCount) {
        addedVisible = lastRenderedItems.length - beforeCount;
        break;
      }
    }
  } catch {
    // Silent failure on automatic scroll; user can continue scrolling to retry.
  } finally {
    if (epoch === feedLoadEpoch) {
      loadingMore = false;
      lastLoadMoreAt = Date.now();
      updateFeedSentinel();
      if (
        addedVisible > 0 &&
        !feedExhausted &&
        document.documentElement.scrollHeight <= window.innerHeight + 80
      )
        requestAnimationFrame(maybeLoadMore);
    }
  }
}

async function syncList(kind, type, local, publish) {
  if (!pubkey) return message("Connetti la tua identità.");
  const identity = pubkey;
  try {
    const events = await pool.querySync(relays, {
      kinds: [kind],
      authors: [identity],
      limit: 1,
    });
    if (identity !== pubkey) return;
    const latest = events.sort((a, b) => b.created_at - a.created_at)[0];
    if (publish) {
      const hidden = kind === 10000 ? privateMuted : privateBookmarks;
      const next = mergePublicList(
        latest,
        type,
        [...local].filter((id) => !hidden.has(id)),
      );
      if (kind === 10003)
        next.tags = mergePublicList(
          next,
          "a",
          [...savedRefs].filter((ref) => !privateSavedRefs.has(ref)),
        ).tags;
      if (await sendEvent(kind, next.tags, next.content))
        message("Elementi aggiunti alla lista pubblica.");
    } else {
      for (const t of latest?.tags || [])
        if (t[0] === type && /^[a-f0-9]{64}$/.test(t[1])) local.add(t[1]);
      persistAccountList(kind === 10000 ? "muted" : "bookmarks", local);
      if (kind === 10003) {
        for (const t of latest?.tags || [])
          if (t[0] === "a" && /^(30023|34550):[a-f0-9]{64}:/.test(t[1]))
            savedRefs.add(t[1]);
        localStorage.setItem(
          accountListKey("saved-refs"),
          JSON.stringify(
            [...savedRefs].filter((ref) => !privateSavedRefs.has(ref)),
          ),
        );
        loadBookmarks();
      }
      render();
      message("Elementi pubblici importati.");
    }
  } catch {
    message("Sincronizzazione non riuscita.");
  }
}

function setRoute(page, id) {
  const hash = routeHash(page, id);
  if (location.hash !== hash)
    history.pushState(
      page === "thread" ? { outkastThread: true } : null,
      "",
      hash,
    );
}
let lastAppliedHash = null;
function applyRoute() {
  lastAppliedHash = location.hash;
  const route = parseRoute(location.hash);
  if (["article", "poll", "community"].includes(route.page))
    openSocial(route.page, route.id);
  else if (route.page === "profile") openProfile(route.id);
  else if (route.page === "thread") openEvent(route.id);
  else if (["wot", "trending"].includes(route.page)) {
    const returningFromThread = selected === "thread" && threadOrigin?.view === route.page;
    selected = route.page;
    if (returningFromThread) {
      visibleLimit = Math.max(40, threadOrigin.visibleLimit || 40);
      pendingScrollRestore = threadOrigin.scrollY;
      pageSkipScroll.add(selected);
      threadOrigin = null;
    }
    render();
  } else document.querySelector(`[data-view="${route.page}"]`)?.click();
}
const onRouteChange = () => {
  if (location.hash === lastAppliedHash) return;
  applyRoute();
};
window.addEventListener("popstate", () => applyRoute());
window.addEventListener("hashchange", onRouteChange);
if (location.hash) applyRoute();

async function publishRouted(destinations, event) {
  destinations = relaySelection(destinations).filter((url) =>
    relays.includes(url),
  );
  if (!destinations.length) destinations = [...relays];
  const authorList = directory.entries.get(event.pubkey)?.event;
  if (authorList && event.kind !== 10002)
    void Promise.allSettled(
      pool.publish(destinations, authorList, { maxWait: 2000 }),
    );
  if (pubkey !== event.pubkey) throw new Error("Sessione cambiata.");
  await publisher.send(event, destinations);
  store.put(event);
  if ([5, 6, 7].includes(event.kind)) stats.ingest(event);
}
function mountRelayPreferences() {
  const section = document.createElement("section");
  section.className = "panel";
  section.innerHTML =
    '<h3>Relay personali NIP-65</h3><p>Un relay per riga. Lettura: menzioni ricevute. Scrittura: note pubblicate.</p><div class="settings-form"><label>Lettura<textarea id="relay-read"></textarea></label><label>Scrittura<textarea id="relay-write"></textarea></label><div class="message-controls"><button id="relay-fetch">Carica lista pubblica</button><button id="relay-save">Pubblica lista</button></div><label><input id="relay-auth" type="checkbox"> Consenti autenticazione NIP-42 sui relay configurati in questo browser</label></div>';
  content.append(section);
  const auth = section.querySelector("#relay-auth");
  auth.checked = !!pubkey && relays.every((url) => relayAccess.allowed(url));
  auth.onchange = () => {
    try {
      relayAccess.configure(relays, auth.checked);
    } catch (err) {
      auth.checked = false;
      message(err.message);
    }
  };
  section.querySelector("#relay-fetch").onclick = async () => {
    if (!pubkey) return message("Connetti la tua identità.");
    const identity = pubkey;
    try {
      directory.entries.delete(identity);
      await directory.load([identity]);
      if (identity !== pubkey || !section.isConnected) return;
      section.querySelector("#relay-read").value = directory
        .relaysFor(identity, "read")
        .join("\n");
      section.querySelector("#relay-write").value = directory
        .relaysFor(identity, "write")
        .join("\n");
    } catch {
      message("Lista relay non disponibile.");
    }
  };
  section.querySelector("#relay-save").onclick = async () => {
    if (!pubkey) return message("Connetti la tua identità.");
    const identity = pubkey;
    try {
      const parse = (id) => {
        const values = section
          .querySelector(id)
          .value.split(/\s+/)
          .filter(Boolean);
        if (values.length > MAX_RELAYS) throw new Error("Troppi relay in questa categoria.");
        return [
          ...new Set(
            values.map((u) => {
              const value = secureRelay(u);
              if (!value) throw new Error("Inserisci relay wss:// validi.");
              return value;
            }),
          ),
        ];
      };
      const read = parse("#relay-read"),
        write = parse("#relay-write");
      if (!read.length || !write.length)
        throw new Error("Configura almeno un relay in ogni categoria.");
      await directory.load([identity]);
      if (identity !== pubkey) return;
      const old = directory.entries.get(identity)?.event;
      const tags = (old?.tags || []).filter((t) => t[0] !== "r");
      for (const u of new Set([...read, ...write]))
        tags.push(
          read.includes(u) && write.includes(u)
            ? ["r", u]
            : ["r", u, read.includes(u) ? "read" : "write"],
        );
      if (new Set([...read, ...write]).size > MAX_RELAYS) throw new Error("Troppi relay in totale.");
      const event = await getSigner().signEvent({
        kind: 10002,
        pubkey: identity,
        created_at: Math.floor(Date.now() / 1000),
        tags,
        content: old?.content || "",
      });
      if (
        identity !== pubkey ||
        event.pubkey !== identity ||
        !verifyEvent(event)
      )
        throw new Error("Sessione cambiata.");
      applyRelaySelection([...read, ...write]);
      localStorage.setItem(
        "outkast-relays:" + identity,
        JSON.stringify(publicRelays()),
      );
      await Promise.any(pool.publish(relays, event));
      directory.entries.delete(identity);
      message("Lista relay pubblicata.");
    } catch (err) {
      message(err.message);
    }
  };
}
pool.automaticallyAuth = (url) => relayAccess.handler(url);

async function zap(recipient, note) {
  const { openZapDialog } = await import("./zap-dialog.js");
  openZapDialog({
    recipient,
    note,
    getIdentity: () => pubkey,
    getSigner: () => getSigner(),
    getRelays: () => relays,
    nwc,
    onPaid: () => feedback.celebrate("zap", document.querySelector("#zap-pay")),
    getProfile: async (key) => {
      const events = await pool.querySync(relays, {
        kinds: [0],
        authors: [key],
        limit: 1,
      });
      const event = events.sort((a, b) => b.created_at - a.created_at)[0];
      if (event) {
        try {
          const profile = cleanProfile(JSON.parse(event.content));
          profiles.set(key, profile);
          return profile;
        } catch {}
      }
      return profiles.get(key) || {};
    },
  });
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .catch(() =>
        message("Installazione offline non disponibile in questo browser."),
      );
  });
}

function accountListKey(name) {
  return "outkast-" + name + ":" + (pubkey || "guest");
}
function switchAccountLists() {
  privateMuted.clear();
  privateBookmarks.clear();
  privateSavedRefs.clear();
  savedContents.clear();
  savedRefs = new Set(storedArray(accountListKey("saved-refs")));
  dismissedSaved = new Set(storedArray(accountListKey("saved-dismissed")));
  savedImportAt = 0;
  muted = new Set(
    storedArray(
      accountListKey("muted"),
      pubkey ? [] : storedArray("outkast-muted"),
    ),
  );
  bookmarks = new Set(
    storedArray(
      accountListKey("bookmarks"),
      pubkey ? [] : storedArray("outkast-bookmarks"),
    ),
  );
}
async function manageList(kind, type) {
  if (!pubkey) return message("Connetti la tua identità.");
  const { showListDialog } = await import("./list-dialog.js");
  showListDialog({
    kind,
    type,
    pool,
    getRelays: () => relays,
    getIdentity: () => pubkey,
    getSigner,
    sendTemplate: publishTemplate,
    onSaved: (publicIds, privateIds, snapshot) => {
      const publicTags =
          snapshot?.publicTags || publicIds.map((id) => [type, id]),
        privateTags =
          snapshot?.privateTags || privateIds.map((id) => [type, id]);
      const publicValues = publicTags
          .filter((t) => t[0] === (kind === 10000 ? "p" : "e"))
          .map((t) => t[1]),
        privateValues = privateTags
          .filter((t) => t[0] === (kind === 10000 ? "p" : "e"))
          .map((t) => t[1]);
      const hidden = new Set(
        privateValues.filter((id) => !publicValues.includes(id)),
      );
      if (kind === 10000) {
        privateMuted = hidden;
        muted = new Set([...publicValues, ...privateValues]);
      } else {
        const before = [...bookmarks, ...savedRefs];
        privateBookmarks = hidden;
        bookmarks = new Set([...publicValues, ...privateValues]);
        const publicRefs = publicTags
            .filter((t) => t[0] === "a")
            .map((t) => t[1]),
          privateRefs = privateTags
            .filter((t) => t[0] === "a")
            .map((t) => t[1]);
        privateSavedRefs = new Set(
          privateRefs.filter((ref) => !publicRefs.includes(ref)),
        );
        savedRefs = new Set([...publicRefs, ...privateRefs]);
        for (const value of before) if (!bookmarks.has(value) && !savedRefs.has(value)) rememberSavedChoice(value, false);
        for (const value of [...bookmarks, ...savedRefs]) rememberSavedChoice(value, true);
        localStorage.setItem(
          accountListKey("saved-refs"),
          JSON.stringify(publicRefs),
        );
      }
      localStorage.setItem(
        accountListKey(kind === 10000 ? "muted" : "bookmarks"),
        JSON.stringify(publicValues),
      );
      if (kind === 10003) loadBookmarks();
      render();
    },
  });
}

function rememberSavedChoice(value, saved) {
  if (saved) dismissedSaved.delete(value);
  else dismissedSaved.add(value);
  while (dismissedSaved.size > 2000) dismissedSaved.delete(dismissedSaved.values().next().value);
  try {
    localStorage.setItem(accountListKey("saved-dismissed"), JSON.stringify([...dismissedSaved]));
  } catch {}
}
// Saved notes and articles made in other Nostr apps live on the person's relays, not in this browser.
// Opening Saved reads the public ones by itself (at most every two minutes); the button also reads the
// private ones, because a signer may ask for approval to decrypt them.
async function importSaved({ includePrivate = false, force = false } = {}) {
  if (!pubkey || savedImporting) return null;
  if (!force && Date.now() - savedImportAt < 120000) return null;
  const identity = pubkey,
    epoch = signerEpoch,
    current = () => identity === pubkey && epoch === signerEpoch;
  savedImporting = true;
  try {
    const { newBookmarks, readBookmarks } = await import("../services/bookmark-import.js");
    await directory.load([identity]).catch(() => {});
    if (!current()) return null;
    const found = await readBookmarks({
      pool,
      relays: [...new Set([...relays, ...directory.relaysFor(identity, "write")])],
      identity,
      signer: includePrivate ? getSigner() : null,
      includePrivate,
      isCurrent: current,
    });
    if (!current()) return null;
    savedImportAt = Date.now();
    const fresh = newBookmarks(found, { ids: bookmarks, refs: savedRefs, dismissed: dismissedSaved });
    for (const id of [...fresh.ids, ...fresh.privateIds]) bookmarks.add(id);
    for (const id of fresh.privateIds) privateBookmarks.add(id);
    for (const ref of [...fresh.refs, ...fresh.privateRefs]) savedRefs.add(ref);
    for (const ref of fresh.privateRefs) privateSavedRefs.add(ref);
    persistAccountList("bookmarks", bookmarks);
    localStorage.setItem(accountListKey("saved-refs"), JSON.stringify([...savedRefs].filter((ref) => !privateSavedRefs.has(ref))));
    const added = fresh.ids.length + fresh.refs.length + fresh.privateIds.length + fresh.privateRefs.length;
    if (added) loadBookmarks();
    return { added, lists: found.lists, unreadable: found.unreadable };
  } catch {
    return { failed: true };
  } finally {
    savedImporting = false;
  }
}
async function importSavedWithStatus(options) {
  const line = () => document.querySelector("#saved-import-status");
  if (!pubkey) {
    if (line()) line().textContent = "";
    return;
  }
  if (line()) line().textContent = "Cerco i salvati fatti con le altre app…";
  const result = await importSaved(options);
  const node = line();
  if (!node || selected !== "bookmarks") return;
  if (!result) node.textContent = "";
  else if (result.failed) node.textContent = "Non sono riuscito a leggere i salvati dai relay.";
  else {
    const parts = [result.added ? `Importati ${result.added} salvati dalle altre app.` : "Nessun nuovo salvato dalle altre app."];
    if (result.unreadable) parts.push(`${result.unreadable} liste private non si sono potute leggere con questo accesso.`);
    node.textContent = parts.join(" ");
  }
}

function persistAccountList(name, ids) {
  const hidden = name === "muted" ? privateMuted : privateBookmarks;
  localStorage.setItem(
    accountListKey(name),
    JSON.stringify([...ids].filter((id) => !hidden.has(id))),
  );
}

let storeFrame = null;
let changedEvents = new Map();
store.subscribe((batch) => {
  for (const event of batch)
    if (event.kind === 9735) {
      changedEvents.set(event.id, event);
      if (changedEvents.size > 256)
        changedEvents.delete(changedEvents.keys().next().value);
    }
  if (storeFrame !== null) return;
  storeFrame = requestAnimationFrame(() => {
    storeFrame = null;
    for (const [key, event] of profileCache.events)
      if (store.isDeleted(event)) {
        profileCache.invalidate(key);
        profileChanged(key, {});
      }
    const changes = [...changedEvents.values()];
    changedEvents.clear();
    for (const e of changes)
      if (
        e.kind === 9735 &&
        !zapValidator.valid.has(e.id) &&
        !zapValidator.errors.has(e.id)
      )
        validateZap(e);
    drawNotes();
    updateStats();
    social.refresh?.();
    if (document.querySelector("#feed")) feedPolls.refresh(document.querySelector("#feed"));
    drawSearchResults();
    drawSavedContent();
    if (selected === "notifications") notificationsPage.refresh();
    updateBadges();
  });
});
window.addEventListener("outkast-nip05", () => { if (["discover", "trending"].includes(selected)) { drawNotes(); drawSearchResults(); } orbit.refresh(); });
window.addEventListener("outkast-preferences", () => {
  drawNotes(); social.refresh?.(); updateBadges();
  if (selected === "notifications") notificationsPage.refresh();
  if (selected === "profile") { updateProfileCounts(); void followerCounts.request(profileKey); }
});
window.addEventListener("outkast-privacy", () => {
  drawNotes();
  cards.refresh();
  if (selected === "notifications") notificationsPage.refresh();
});
window.addEventListener("pagehide", () => {
  signerEpoch++;
  // The signer may have moved us to other relays since sign-in: remember the current ones.
  if (pubkey && loadSession()?.kind === "nip46") persistRemoteSession(pubkey);
  feedObserver?.disconnect();
  feedObserver = null;
  observedSentinel = null;
  if (scrollCheckFrame !== null) {
    cancelAnimationFrame(scrollCheckFrame);
    scrollCheckFrame = null;
  }
  deletionWatcher.close();
  profileCache.close();
  nwc.disconnect();
  thread.stop();
  feedPolls.close();
  stats.close();
  social.stop();
  pool.destroy();
  remoteSession?.close();
});

window.addEventListener("pageshow", (event) => {
  // pagehide has disposed connections and sensitive in-memory sessions.
  if (event.persisted) location.reload();
});

async function resolvePublicProfile(key) {
  await directory.load([key]);
  const events = await pool.querySync(
    [...new Set([...relays, ...directory.relaysFor(key, "write")])],
    { kinds: [0], authors: [key], limit: 1 },
  );
  const event = events.sort((a, b) => b.created_at - a.created_at)[0];
  if (event) {
    store.put(event);
    const value = cleanProfile(JSON.parse(event.content));
    if (value && typeof value === "object" && !Array.isArray(value)) {
      profiles.set(key, value);
      return value;
    }
  }
  return profiles.get(key) || {};
}

function drawSearchResults() {
  const node = document.querySelector("#search-results");
  if (!node || selected !== "discover") return;
  const results = [...searchResults.values()].filter((e) => store.visible(e) && (!searchPlan || searchPlan.matches(e)));
  node.innerHTML = results
    .map((e) => {
      let title, description;
      if (e.kind === 0) {
        try {
          const p = cleanProfile(JSON.parse(e.content));
          profiles.set(e.pubkey, p);
          title = profileName(e.pubkey, p);
          description = p.nip05 || p.about || "";
        } catch {
          return "";
        }
      } else {
        title =
          e.tags.find(
            (t) => t[0] === (e.kind === 30023 ? "title" : "name"),
          )?.[1] || e.content.slice(0, 200);
        description = {
          30023: "Articolo",
          1068: "Sondaggio",
          34550: "Community",
        }[e.kind];
      }
      return `<article class="note"><div class="note-body"><strong data-user-content>${escape(title)}</strong><p data-user-content>${escape(description)}</p><button data-search-open="${e.id}">Apri</button></div></article>`;
    })
    .join("");
  node.querySelectorAll("[data-search-open]").forEach(
    (b) =>
      (b.onclick = () => {
        const e = searchResults.get(b.dataset.searchOpen);
        if (e.kind === 0) openProfile(e.pubkey);
        else if (e.kind === 1068) openSocial("poll", e.id);
        else
          openSocial(
            e.kind === 30023 ? "article" : "community",
            nip19.naddrEncode({
              kind: e.kind,
              pubkey: e.pubkey,
              identifier: e.tags.find((t) => t[0] === "d")?.[1] || "",
            }),
          );
      }),
  );
}
function mountRelayDiagnostics() {
  const section = document.createElement("section");
  section.id = "relay-diagnostics";
  section.className = "panel";
  content.append(section);
  drawRelayDiagnostics();
}
function drawRelayDiagnostics() {
  const section = document.querySelector("#relay-diagnostics");
  const badge = document.querySelector("#relay-auth-badge");
  if (badge) badge.textContent = relayAccess.pending.size || "";
  if (!section) return;
  const connections = [...pool.listConnectionStatus()];
  section.innerHTML = `<h3>Connessioni e pubblicazioni</h3>${connections.map(([url, online]) => `<p>${escape(url)} · ${online ? "Connesso" : "Disconnesso"}</p>`).join("")}<h3>Autorizzazioni richieste</h3>${[...relayAccess.pending].map((url) => `<p>${escape(url)} <button data-auth-relay="${escape(url)}">Autorizza questo relay</button></p>`).join("") || "<p>Nessuna richiesta in attesa.</p>"}<h3>Relay autorizzati per questa identità</h3>${
    relayAccess
      .approved()
      .map(
        (url) =>
          `<p>${escape(url)} <button data-revoke-auth="${escape(url)}">Revoca autorizzazione locale</button></p>`,
      )
      .join("") || "<p>Nessun relay autorizzato.</p>"
  }<h3>Ultime pubblicazioni</h3>${[...publisher.deliveries.values()]
    .reverse()
    .slice(0, 20)
    .map(
      (job) =>
        `<div class="delivery"><p>Evento ${job.event.kind}: ${job.accepted.size}/${job.urls.length} relay · ${escape(job.status)}</p>${[...job.failed].map(([url, error]) => `<small>${escape(url)}: ${escape(error)}</small>`).join("<br>")}${["partial", "failed"].includes(job.status) ? `<button data-retry-publish="${job.id}" ${job.busy ? "disabled" : ""}>Riprova sui relay mancanti</button>` : ""}</div>`,
    )
    .join("")}`;
  section.querySelectorAll("[data-revoke-auth]").forEach(
    (b) =>
      (b.onclick = () => {
        try {
          relayAccess.configure([b.dataset.revokeAuth], false);
          pool.close([b.dataset.revokeAuth]);
          drawRelayDiagnostics();
          message("Autorizzazione locale rimossa.");
        } catch (err) {
          message(err.message);
        }
      }),
  );
  section.querySelectorAll("[data-auth-relay]").forEach(
    (b) =>
      (b.onclick = async () => {
        b.disabled = true;
        try {
          await relayAccess.approve(b.dataset.authRelay);
          await reconnectReaders();
          message("Relay autorizzato.");
        } catch (err) {
          message(err.message);
        } finally {
          drawRelayDiagnostics();
        }
      }),
  );
  section.querySelectorAll("[data-retry-publish]").forEach(
    (b) =>
      (b.onclick = async () => {
        try {
          const job = await publisher.retry(b.dataset.retryPublish);
          store.put(job.event);
          if (job.event.kind === 1) receiveNote(job.event);
          if ([5, 6, 7].includes(job.event.kind)) stats.ingest(job.event);
          message("Pubblicazione aggiornata.");
        } catch (err) {
          message(err.message);
        } finally {
          drawRelayDiagnostics();
        }
      }),
  );
}
async function reconnectReaders() {
  startGlobalFeed();
  if (pubkey) {
    startFollowing();
    startNotifications();
    if (chats.active) chats.start().catch((err) => message(err.message));
  }
  if (selected === "profile" && profileKey) openProfile(profileKey);
  else if (selected === "thread" && threadId) openThread(threadId);
  else if (
    [
      "article",
      "community",
      "poll",
      "articles",
      "communities",
      "polls",
    ].includes(selected)
  )
    social.open(selected, socialId);
  drawRelayDiagnostics();
}
window.addEventListener("online", () => { reconnectReaders(); orbit.render(); });
window.addEventListener("offline", () => orbit.render());

function contentRef(event) {
  return [30023, 34550].includes(event.kind)
    ? `${event.kind}:${event.pubkey}:${event.tags.find((t) => t[0] === "d")?.[1] || ""}`
    : event.id;
}
function isContentSaved(event) {
  const ref = contentRef(event);
  return [30023, 34550].includes(event.kind)
    ? savedRefs.has(ref)
    : bookmarks.has(ref);
}
function toggleContentSaved(event) {
  const ref = contentRef(event);
  if ([30023, 34550].includes(event.kind)) {
    savedRefs.has(ref) ? savedRefs.delete(ref) : savedRefs.add(ref);
    rememberSavedChoice(ref, savedRefs.has(ref));
    localStorage.setItem(
      accountListKey("saved-refs"),
      JSON.stringify([...savedRefs].filter((v) => !privateSavedRefs.has(v))),
    );
  } else {
    bookmarks.has(ref) ? bookmarks.delete(ref) : bookmarks.add(ref);
    rememberSavedChoice(ref, bookmarks.has(ref));
    persistAccountList("bookmarks", bookmarks);
  }
  savedContents.set(event.id, event);
  message(
    isContentSaved(event)
      ? "Contenuto salvato in questo browser."
      : "Contenuto rimosso dai salvati.",
  );
}
function drawSavedContent() {
  const node = document.querySelector("#saved-content");
  if (!node || selected !== "bookmarks") return;
  const events = [...savedContents.values()].filter(
    (e) => store.visible(e) && isContentSaved(e),
  );
  node.innerHTML = events
    .map(
      (e) =>
        `<article class="note"><div class="note-body"><strong>${escape(e.tags.find((t) => t[0] === (e.kind === 30023 ? "title" : "name"))?.[1] || e.content.slice(0, 200))}</strong><p>${{ 30023: "Articolo", 1068: "Sondaggio", 34550: "Community" }[e.kind]}</p><button data-saved-open="${e.id}">Apri</button><button data-saved-remove="${e.id}">Rimuovi</button></div></article>`,
    )
    .join("");
  node.querySelectorAll("[data-saved-open]").forEach(
    (b) =>
      (b.onclick = () => {
        const e = savedContents.get(b.dataset.savedOpen);
        if (e.kind === 1068) openSocial("poll", e.id);
        else
          openSocial(
            e.kind === 30023 ? "article" : "community",
            nip19.naddrEncode({
              kind: e.kind,
              pubkey: e.pubkey,
              identifier: e.tags.find((t) => t[0] === "d")?.[1] || "",
            }),
          );
      }),
  );
  node.querySelectorAll("[data-saved-remove]").forEach(
    (b) =>
      (b.onclick = () => {
        toggleContentSaved(savedContents.get(b.dataset.savedRemove));
        drawSavedContent();
      }),
  );
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && selected === "messages")
    drawMessages();
});

function loadExperience() {
  loadPreferences(pubkey);
  const owner = pubkey || "guest";
  blocked = new Set(storedArray("outkast-blocked:" + owner));
  try {
    wotEnabled = localStorage.getItem("outkast-wot:" + owner) !== "off";
    followingReplies =
      localStorage.getItem("outkast-following-replies:" + owner) === "on";
    wotMinimum = Math.max(
      1,
      Math.min(
        5,
        Number(localStorage.getItem("outkast-wot-min:" + owner) || 1),
      ),
    );
    incomingPow = Math.max(
      0,
      Math.min(
        20,
        Number(localStorage.getItem("outkast-incoming-pow:" + owner) || 0),
      ),
    );
    outgoingPow =
      typeof Worker === "undefined"
        ? 0
        : Math.max(
            0,
            Math.min(
              20,
              Number(
                localStorage.getItem("outkast-outgoing-pow:" + owner) || 12,
              ),
            ),
          );
  } catch {}
  globalThis.dispatchEvent?.(
    new CustomEvent("outkast-identity", { detail: { identity: pubkey } }),
  );
}
function applyRelaySelection(values) {
  const next = relaySelection([...values, ...localRelays], { local: localRelays });
  if (!next.length) return;
  if (next.join(",") === relays.join(",")) return;
  relays = next;
  askedQuotes.clear();
  pool.selectRelays(relays);
  startGlobalFeed();
  if (pubkey) {
    trust.start(
      pubkey,
      [...follows].filter((key) => !blocked.has(key)),
      wotMinimum,
    );
    startFollowing();
  }
  drawTrustStatus();
  drawNotes();
}
async function loadOwnRelays() {
  const identity = pubkey;
  if (!identity) return;
  const local = storedArray("outkast-relays:" + identity);
  if (local.length) applyRelaySelection(local);
  await directory.load([identity]);
  if (pubkey !== identity) return;
  const entry = directory.entries.get(identity);
  if (entry?.event) {
    const next = relaySelection([...entry.read, ...entry.write]);
    if (next.length) {
      applyRelaySelection(next);
      localStorage.setItem("outkast-relays:" + identity, JSON.stringify(next));
    }
  }
}
function scheduleFeedRefresh() {
  clearTimeout(feedRefreshTimer);
  feedRefreshTimer = setTimeout(() => {
    if (selected === "discover") { drawNotes(); drawSearchResults(); return; }
    if (["global", "trending"].includes(selected) && !feedGate.isFrozen(gateKey(selected))) drawNotes();
  }, 180);
}
function composerAvatar() {
  if (!pubkey) return '<img src="/logo.png" alt="">';
  return avatar(pubkey, profiles.get(pubkey), { interactive: false });
}
// Feed modes live in the sticky header; the secondary controls open from one popover.
// A function, not a module constant: the first render can run from applyRoute() while this file is still loading.
function feedTabsMarkup() {
  const tabs = [
    ["following", "Seguiti"],
    ["global", "Per te"],
    ["wot", "Web of Trust"],
    ["trending", "Tendenze"],
    ["articles", "Long-form"],
  ];
  return `<div class="feed-tabs" role="group" aria-label="Ordine del feed">${tabs.map(([mode, label]) => mode === "following"
    ? `<button type="button" class="feed-tab-dropdown" data-feed-mode="${mode}" aria-pressed="${selected === mode}" aria-haspopup="menu" aria-expanded="false"><span>${label}</span>${icon("chevronDown", 14)}</button>`
    : `<button type="button" data-feed-mode="${mode}" aria-pressed="${selected === mode}">${label}</button>`).join("")}<span class="tab-indicator" aria-hidden="true"></span></div>`;
}
function bindFeedTabs(tabs) {
  tabs.querySelectorAll("[data-feed-mode]").forEach(
    (b) =>
      (b.onclick = (event) => {
        if (b.dataset.feedMode === "following") {
          if (selected === "following") {
            void openFollowingMenu(b, { ignoreEvent: event });
            return;
          }
          userPickedFeed = true;
          selected = "following";
          resetFeedPagination();
          refreshTimeline(selected);
          setRoute(selected);
          render();
          const trigger = document.querySelector('#header-tabs [data-feed-mode="following"]');
          if (trigger) void openFollowingMenu(trigger, { toggle: false, ignoreEvent: event });
          return;
        }
        followingMenu?.close({ focus: false });
        if (selected === b.dataset.feedMode) return;
        userPickedFeed = true;
        // Long-form is the article list: it is its own page, reached from the same strip.
        if (b.dataset.feedMode === "articles") return openSocial("articles");
        selected = b.dataset.feedMode;
        if (selected === "trending") void pulse.start();
        resetFeedPagination();
        refreshTimeline(selected);
        setRoute(selected);
        render();
      }),
  );
}
// The article list has no feed settings, only the strip that leads back to the other tabs.
function mountFeedTabs() {
  const tabs = document.querySelector("#header-tabs");
  tabs.innerHTML = feedTabsMarkup();
  bindFeedTabs(tabs);
  interfaceUI.placeIndicator();
}
function mountFeedControls() {
  const tabs = document.querySelector("#header-tabs");
  if (!["global", "following", "wot", "trending"].includes(selected)) {
    tabs.textContent = "";
    return;
  }
  const relayOptions = relays
    .map((url) => `<option value="${escape(url)}" ${url === feedRelay ? "selected" : ""}>${escape(url)}</option>`)
    .join("");
  tabs.innerHTML = `${feedTabsMarkup()}<details class="feed-config"><summary class="icon-button" aria-label="Impostazioni del feed" title="Impostazioni del feed">${icon("sliders", 18)}</summary><div class="feed-config-panel float"><h3>Feed</h3>${selected === "global" ? `<label class="feed-relay">Esplora relay<select id="feed-relay"><option value="">Tutti i relay configurati</option>${relayOptions}</select></label>` : ""}<div class="trust-toolbar"><button type="button" id="wot-toggle" aria-pressed="${!!pubkey && wotEnabled}" ${!pubkey ? "disabled" : ""}>${pubkey && wotEnabled ? "Rete fidata attiva" : "Rete pubblica"}</button><span id="trust-status" role="status"></span></div><details class="feed-explanation"><summary>Come viene ordinato il feed?</summary><p>Per te combina freschezza, relazioni e interazioni da persone distinte. Seguiti e Web of Trust sono cronologici. Tendenze considera il periodo selezionato: zap da persone distinte, repost e citazioni, risposte e reaction. Mostra una nota per autore ed esclude duplicati. I risultati riguardano solo gli eventi ricevuti dai relay selezionati.</p></details></div></details>`;
  bindFeedTabs(tabs);
  const relaySelect = tabs.querySelector("#feed-relay");
  if (relaySelect)
    relaySelect.onchange = (e) => {
      feedRelay = e.target.value;
      resetFeedPagination();
      startGlobalFeed();
      drawNotes();
    };
  tabs.querySelector("#wot-toggle").onclick = () => {
    wotEnabled = !wotEnabled;
    localStorage.setItem(
      "outkast-wot:" + (pubkey || "guest"),
      wotEnabled ? "on" : "off",
    );
    render();
  };
  drawTrustStatus();
  interfaceUI.placeIndicator();
  const actions = document.querySelector(".compose-actions");
  if (actions && !document.querySelector("#cancel-mining")) {
    const status = document.createElement("span");
    status.id = "mining-status";
    status.setAttribute("role", "status");
    actions.before(status);
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.id = "cancel-mining";
    cancel.hidden = true;
    cancel.textContent = "Annulla mining";
    actions.before(cancel);
  }
}
function drawTrustStatus() {
  const status = document.querySelector("#trust-status");
  if (!status) return;
  if (!pubkey) {
    status.textContent = "Accedi per costruire la tua rete fidata.";
    return;
  }
  const coverage = trust.coverage;
  status.textContent = trust.loading
    ? "Costruzione della rete fidata…"
    : `${follows.size} seguiti · ${trust.graph.second.size} amici di amici · ${coverage.loaded}/${coverage.total} liste ricevute`;
}
function mountExperienceSettings(host) {
  const section = document.createElement("section");
  section.className = "panel settings-card experience-settings";
  section.innerHTML = `<h3>La tua esperienza</h3><div class="settings-form"><label class="switch-row" for="settings-wot"><span class="switch-copy"><strong>Rete fidata</strong><small>Filtra Home e Tendenze con te, i tuoi seguiti e le persone seguite dai tuoi amici. Non garantisce l’assenza di spam; senza contatti il feed può essere vuoto.</small></span><input id="settings-wot" class="switch" type="checkbox" role="switch" ${wotEnabled ? "checked" : ""}></label><label>Conferme necessarie dagli amici<select id="settings-wot-min">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === wotMinimum ? "selected" : ""}>${n}</option>`).join("")}</select></label><label>Proof of work minimo per autori sconosciuti<select id="settings-incoming-pow">${[0, 8, 12, 16, 20].map((n) => `<option value="${n}" ${n === incomingPow ? "selected" : ""}>${n === 0 ? "Disattivato" : n + " bit"}</option>`).join("")}</select></label><label>Proof of work delle tue note<select id="settings-outgoing-pow" ${typeof Worker === "undefined" ? "disabled" : ""}>${[0, 8, 12, 16, 20].map((n) => `<option value="${n}" ${n === outgoingPow ? "selected" : ""}>${n === 0 ? "Disattivato" : n + " bit"}</option>`).join("")}</select></label><p class="settings-hint">Il mining usa il dispositivo prima della firma, può consumare batteria e può essere annullato conservando la bozza.</p><label class="switch-row" for="settings-sounds"><span class="switch-copy"><strong>Suoni</strong><small>Per like, zap e pubblicazione.</small></span><input id="settings-sounds" class="switch" type="checkbox" role="switch" ${feedback.enabled ? "checked" : ""}></label><label>Volume<input id="settings-volume" type="range" min="0" max="0.5" step="0.01" value="${feedback.volume}"></label></div>`;
  host.append(section);
  const owner = pubkey || "guest";
  section.querySelector("#settings-wot").onchange = (e) => {
    wotEnabled = e.target.checked;
    localStorage.setItem("outkast-wot:" + owner, wotEnabled ? "on" : "off");
  };
  section.querySelector("#settings-wot-min").onchange = (e) => {
    wotMinimum = Number(e.target.value);
    localStorage.setItem("outkast-wot-min:" + owner, String(wotMinimum));
    trust.start(pubkey, [...follows].filter((key) => !blocked.has(key)), wotMinimum);
  };
  section.querySelector("#settings-incoming-pow").onchange = (e) => {
    incomingPow = Number(e.target.value);
    localStorage.setItem("outkast-incoming-pow:" + owner, String(incomingPow));
  };
  section.querySelector("#settings-outgoing-pow").onchange = (e) => {
    outgoingPow = Number(e.target.value);
    localStorage.setItem("outkast-outgoing-pow:" + owner, String(outgoingPow));
  };
  const sound = () =>
    feedback.configure(
      section.querySelector("#settings-sounds").checked,
      Number(section.querySelector("#settings-volume").value),
    );
  section.querySelector("#settings-sounds").onchange = sound;
  section.querySelector("#settings-volume").oninput = sound;
}
async function personAction(action, key) {
  if (key === pubkey && ["block", "mute", "follow"].includes(action))
    return message("Questo è il tuo profilo.");
  if (action === "profile") {
    openProfile(key);
    return;
  }
  if (action === "follow") {
    await toggleFollow(key);
    return;
  }
  if (action === "mute") {
    muted.has(key) ? muted.delete(key) : muted.add(key);
    persistAccountList("muted", muted);
    drawNotes();
    if (selected === "profile") renderExplore();
    return;
  }
  if (action === "block") {
    blocked.has(key) ? blocked.delete(key) : blocked.add(key);
    localStorage.setItem(
      "outkast-blocked:" + (pubkey || "guest"),
      JSON.stringify([...blocked]),
    );
    if (chatPeer === key) chatPeer = null;
    trust.start(
      pubkey,
      [...follows].filter((p) => !blocked.has(p)),
      wotMinimum,
    );
    render();
    return;
  }
  if (action === "dm") {
    if (!pubkey) return message("Connetti la tua identità.");
    if (blocked.has(key))
      return message("Sblocca questa persona prima di inviare messaggi.");
    chatPeer = key;
    selected = "messages";
    setRoute(selected);
    render();
    document.querySelector("#chat-text")?.focus();
  }
}
function updateProfileCounts() {
  if (selected !== "profile") return;
  const view = profileGraph.get(profileKey);
  const count = followerCounts.get(profileKey);
  const follower = document.querySelector("#follower-count"),
    following = document.querySelector("#following-count");
  if (follower) {
    follower.textContent = count.count !== null ? count.count.toLocaleString(getLocale()) + (count.capped ? "+" : "")
      : count.loading ? "…" : "—";
    follower.title = count.source === "index" ? "Indice pubblico di Nostrich" : "Conteggio dai relay selezionati";
  }
  const coverage = document.querySelector("#profile-count-coverage");
  if (coverage) coverage.textContent = translate(count.source === "index"
    ? "Follower dall’indice pubblico di Nostrich, salvato per un’ora."
    : "Conteggio dai relay selezionati, salvato per un’ora. La copertura può essere parziale.");
  if (following)
    following.textContent = view.followingKnown
      ? String(view.following.length)
      : view.loading
        ? "…"
        : "—";
}
function showConnections(key, mode) {
  if (mode === "followers") profileGraph.watch(key);
  const dialog = document.createElement("dialog");
  dialog.className = "zap-dialog";
  dialog.setAttribute(
    "aria-label",
    mode === "followers" ? "Follower" : "Seguiti",
  );
  dialog.innerHTML = `<h3>${mode === "followers" ? "Follower" : "Seguiti"}</h3><p class="search-help">Dati ricevuti dai relay selezionati. I follower possono essere parziali.</p><div id="connection-list"></div><button type="button" id="connections-more">Carica altri</button><button type="button" id="connections-close">Chiudi</button>`;
  document.body.append(dialog);
  dialog.showModal();
  let limit = 100,
    lastMarkup = "";
  const draw = () => {
    if (!dialog.isConnected) return;
    const view = profileGraph.get(key);
    const ids = view[mode];
    const markup =
      ids
        .slice(0, limit)
        .map(
          (id) =>
            `<button type="button" class="connection-person" data-connection-profile="${id}">${avatar(id, profiles.get(id), { interactive: false })}<span data-user-content>${escape(profileName(id, profiles.get(id)))}</span></button>`,
        )
        .join("") ||
      (view.loading ? "Caricamento…" : "Nessuna persona ricevuta.");
    dialog.querySelector("#connections-more").disabled =
      mode === "following"
        ? !view.loading && limit >= ids.length
        : view.limit >= 2000 && limit >= ids.length;
    if (markup === lastMarkup) return;
    const focused = dialog.querySelector(":focus")?.dataset.connectionProfile;
    lastMarkup = markup;
    dialog.querySelector("#connection-list").innerHTML = markup;
    ids.slice(0, limit).forEach((id) => profileCache.request(id));
    dialog.querySelectorAll("[data-connection-profile]").forEach(
      (b) =>
        (b.onclick = () => {
          dialog.close();
          openProfile(b.dataset.connectionProfile);
        }),
    );
    if (focused)
      dialog
        .querySelector(`[data-connection-profile="${focused}"]`)
        ?.focus({ preventScroll: true });
  };
  const timer = setInterval(draw, 1000);
  dialog.onclose = () => {
    clearInterval(timer);
    dialog.remove();
  };
  dialog.querySelector("#connections-close").onclick = () => dialog.close();
  dialog.querySelector("#connections-more").onclick = () => {
    limit += 100;
    const view = profileGraph.get(key);
    if (
      mode === "followers" &&
      (limit > view.limit || limit > view.followers.length)
    )
      profileGraph.watch(key, Math.min((view.limit || 500) * 2, 2000));
    draw();
  };
  draw();
}
loadExperience();

initI18n();

// --- Persistent sign-in -------------------------------------------------------------------------------
// The signer link is remembered (session-store.js) and re-established on every load, so reloads,
// back/forward-cache returns, relay changes and new tabs do not sign the person out. Only an explicit
// "Disconnetti" (or a signer that refuses us / a different extension account) forgets it.
const waitForExtension = (ms) =>
  new Promise((resolve) => {
    const started = Date.now();
    const look = () => {
      if (window.nostr) return resolve(window.nostr);
      if (Date.now() - started >= ms) return resolve(null);
      setTimeout(look, 100);
    };
    look();
  });
// Transient problems keep the saved session (the signer may just be asleep); only a clear refusal drops it.
const TRANSIENT = /timeout|non risponde|closed|failed to send|network|offline|not open|Failed to fetch/i;
async function restoreSession() {
  const saved = loadSession();
  if (!saved || pubkey || restoring) return;
  restoring = true;
  clearTimeout(restoreTimer);
  const login = document.querySelector("#login");
  const idle = login.textContent;
  login.disabled = true;
  login.textContent = translate("Riconnessione…");
  try {
    if (saved.kind === "nip07") {
      const raw = await waitForExtension(3000);
      if (!raw) throw new Error("estensione non disponibile");
      const identity = await raw.getPublicKey();
      if (identity !== saved.identity) {
        // Not taken over silently, but the saved account is not lost either: it stays in the list.
        suspendSession();
        message("L’account dell’estensione è cambiato: collegati di nuovo.");
        return;
      }
      startSession(identity, raw, { kind: "nip07" });
    } else {
      const session = await ensureRemoteSession();
      const result = await session.restore(saved);
      if (result.identity !== saved.identity) {
        remoteSession?.close();
        clearSession();
        message("Il signer remoto ora usa un’altra identità: collegati di nuovo.");
        return;
      }
      startSession(result.identity, result.signer, { kind: "nip46" });
    }
    restoreRetry = 0;
  } catch (error) {
    remoteSession?.close();
    const keep = saved.kind === "nip07" || TRANSIENT.test(String(error?.message));
    if (!keep) {
      clearSession();
      message("Il signer ha revocato questo accesso: collegati di nuovo.");
    } else if (restoreRetry++ < 3) {
      // The signer or the network may simply be asleep: try again soon, and as soon as the tab is back.
      message("Signer non raggiungibile: riprovo tra poco.");
      restoreTimer = setTimeout(restoreSession, 15000 * restoreRetry);
    } else message("Sessione non ripristinata: premi Connetti per riprovare.");
  } finally {
    restoring = false;
    login.disabled = false;
    if (!pubkey) login.textContent = idle;
  }
}
window.addEventListener("online", () => restoreSession());
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") restoreSession();
});
restoreSession();

