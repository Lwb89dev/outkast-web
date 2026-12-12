// Orbit: the contextual right panel. Everything shown is derived from events this client has
// already received (or from relay connection state). Nothing is invented, estimated or fetched
// on its own: when there is nothing to say, the section simply is not rendered.
import { icon } from "./icons.js";
import { avatar } from "./profile-card.js";
import { profileName } from "../services/profiles.js";
import { translate, getLocale } from "../i18n/index.js";
import { relativeTime } from "./time.js";
import { hashtagsOf, webNotes, trendingTags, recommendedPeople } from "../services/orbit-insights.js";
export { hashtagsOf };

const HOUR = 3600;
const BUCKETS = 30; // minutes of arrival activity kept for the sparkline
const FEED_VIEWS = new Set(["global", "following", "wot", "trending", "discover", "bookmarks"]);

export function createOrbit({
  getNotes,
  getView,
  getFollows,
  getIdentity,
  getProfile,
  requestProfile = () => {},
  getProfileKey,
  getThreadIds,
  isHidden,
  isInWeb = () => false,
  getEvents = () => [],
  relayState,
  onSearch,
  onProfile,
}) {
  const arrivals = new Map(); // minute index -> events received
  let timer = 0;
  let last = 0;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const section = (title) => {
    const node = el("section");
    node.append(el("h3", "orbit-section-title", translate(title)));
    return node;
  };
  const link = ({ label, count, tag, search }) => {
    const li = el("li");
    const button = el("button", "orbit-link" + (tag ? " tag" : ""));
    button.type = "button";
    button.dataset.orbitSearch = search;
    button.append(el("span", "", label));
    const right = el("span", "orbit-link-end");
    if (count) right.append(el("small", "", String(count)));
    right.insertAdjacentHTML("beforeend", icon("external", 15));
    button.append(right);
    li.append(button);
    return li;
  };

  function recent(seconds) {
    const since = Date.now() / 1000 - seconds;
    const list = [];
    for (const note of getNotes().values()) if (note.created_at >= since && !isHidden(note)) list.push(note);
    return list;
  }

  function personRow(key, detail) {
    const li = el("li");
    const button = el("button", "orbit-link");
    button.type = "button";
    button.dataset.orbitProfile = key;
    const profile = getProfile(key);
    if (!profile) requestProfile(key); // names for people outside the visible feed load on demand
    const who = el("span", "orbit-person");
    who.insertAdjacentHTML("beforeend", avatar(key, profile, { interactive: false }));
    who.append(el("span", "", profileName(key, profile)));
    button.append(who);
    if (detail) button.append(el("small", "", detail));
    li.append(button);
    return li;
  }

  function contextFor(view) {
    const out = [];
    if (FEED_VIEWS.has(view)) {
      const entries = getIdentity()
        ? webNotes({ notes: getNotes().values(), events: getEvents(), isInWeb, isHidden, hours: 24 })
        : [];
      const tags = trendingTags(entries).map((row) => [row.tag, row.notes]);
      if (tags.length) {
        const s = section("Nella conversazione");
        const ul = el("ul", "orbit-list");
        for (const [tag, count] of tags)
          ul.append(link({ label: "#" + tag, count, tag: true, search: "#" + tag }));
        s.append(ul);
        out.push(s);
      }
      // A row without a name yet would read "Utente Nostr": ask for the profile and show the row once known.
      const people = recommendedPeople({ entries, follows: getFollows(), identity: getIdentity(), limit: 3 })
        .map((row) => [row.key, row.posts])
        .filter(([key]) => {
        if (getProfile(key)) return true;
        requestProfile(key);
        return false;
      });
      if (people.length) {
        const s = section("Voci attive");
        const ul = el("ul", "orbit-list");
        for (const [key, count] of people) ul.append(personRow(key, String(count)));
        s.append(ul);
        out.push(s);
      }
      if (!getIdentity()) {
        const s = section("Nella conversazione");
        s.append(el("p", "orbit-note", translate("Connetti la tua identità: qui compaiono solo i temi che muove la tua rete di fiducia.")));
        out.push(s);
      }
    } else if (view === "thread") {
      const counts = new Map();
      const ids = getThreadIds();
      for (const note of getNotes().values())
        if (ids.has(note.id)) counts.set(note.pubkey, (counts.get(note.pubkey) || 0) + 1);
      if (counts.size) {
        const s = section("Partecipanti");
        const ul = el("ul", "orbit-list");
        for (const [key, count] of [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8))
          ul.append(personRow(key, String(count)));
        s.append(ul);
        out.push(s);
      }
    } else if (view === "profile") {
      const key = getProfileKey();
      const profile = key ? getProfile(key) : null;
      const authored = [...getNotes().values()].filter((n) => n.pubkey === key);
      const rows = [];
      if (profile?.nip05) rows.push([translate("Identificativo"), profile.nip05]);
      if (authored.length) {
        rows.push([translate("Note caricate"), String(authored.length)]);
        rows.push([translate("Ultima attività"), relativeTime(Math.max(...authored.map((n) => n.created_at)))]);
      }
      if (rows.length) {
        const s = section("Su questa persona");
        const dl = el("dl", "orbit-kv");
        for (const [k, v] of rows) {
          dl.append(el("dt", "", k));
          dl.append(el("dd", "", v));
        }
        s.append(dl);
        out.push(s);
      }
    }
    return out;
  }

  function paintNetwork() {
    const state = relayState();
    const dot = document.querySelector("#relay-dot");
    const status = document.querySelector("#relay-status");
    const count = document.querySelector("#relay-count");
    const title = document.querySelector("#relay-title");
    if (!status) return;
    dot?.classList.toggle("on", state.online > 0);
    const text = state.offline
      ? translate("Offline: i dati già caricati restano disponibili.")
      : !state.ready
      ? translate("Connessione in corso…")
      : state.online
        ? translate("Relay connessi")
        : translate("Nessun relay raggiungibile");
    if (status.textContent !== text) status.textContent = text;
    const ratio = state.ready ? state.online + "/" + state.total : "···";
    if (count.textContent !== ratio) count.textContent = ratio;
    if (title && state.ready) {
      const label = state.online + " " + translate("relay online");
      if (title.textContent !== label) title.textContent = label;
    }
    paintSpark();
  }

  function paintSpark() {
    const svg = document.querySelector("#relay-spark");
    if (!svg) return;
    const now = Math.floor(Date.now() / 60000);
    const values = [];
    for (let i = BUCKETS - 1; i >= 0; i--) values.push(arrivals.get(now - i) || 0);
    const total = values.reduce((a, b) => a + b, 0);
    svg.hidden = total === 0;
    if (!total) return;
    const max = Math.max(...values, 1);
    const points = values
      .map((v, i) => `${((i / (BUCKETS - 1)) * 200).toFixed(1)},${(34 - (v / max) * 30).toFixed(1)}`)
      .join(" ");
    svg.querySelector("polyline").setAttribute("points", points);
    svg.setAttribute(
      "aria-label",
      translate("Note ricevute dai relay negli ultimi 30 minuti") + ": " + total,
    );
  }

  function render() {
    last = Date.now();
    const host = document.querySelector("#orbit-context");
    if (!host) return;
    const sections = contextFor(getView());
    // Only touch the DOM when something visible changed, so hover/focus inside the panel survives.
    const signature = sections.map((s) => s.textContent).join("|");
    if (host.dataset.signature !== signature) {
      host.dataset.signature = signature;
      host.replaceChildren(...sections);
    }
    paintNetwork();
  }

  function refresh() {
    if (timer) return;
    const wait = Math.max(0, 1500 - (Date.now() - last));
    timer = setTimeout(() => {
      timer = 0;
      requestAnimationFrame(render);
    }, wait);
  }

  document.addEventListener("click", (event) => {
    const search = event.target.closest("[data-orbit-search]");
    if (search) onSearch(search.dataset.orbitSearch);
    const person = event.target.closest("[data-orbit-profile]");
    if (person) onProfile(person.dataset.orbitProfile);
  });

  return {
    record(createdAt) {
      // Bucket by arrival time, not by event timestamp: it measures what the relays deliver to us.
      const minute = Math.floor(Date.now() / 60000);
      arrivals.set(minute, (arrivals.get(minute) || 0) + 1);
      for (const key of arrivals.keys()) if (key < minute - BUCKETS) arrivals.delete(key);
      refresh();
    },
    refresh,
    render,
    locale: getLocale,
  };
}
