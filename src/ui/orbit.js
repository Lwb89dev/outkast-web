// Orbit: the contextual right panel. Everything shown is derived from events this client has
// already received (or from relay connection state). Nothing is invented, estimated or fetched
// on its own: when there is nothing to say, the section simply is not rendered.
import { icon } from "./icons.js";
import { avatar } from "./profile-card.js";
import { profileName } from "../services/profiles.js";
import { translate, getLocale } from "../i18n/index.js";
import { relativeTime } from "./time.js";
import { hashtagsOf, webNotes, trendingTags, trendingNotes, recommendedPeople, WINDOWS } from "../services/orbit-insights.js";
import { TRENDING_WINDOWS } from "../services/trending.js";
import { excerptOf } from "../lib/content.js";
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
  getZap = () => null, isVerified = () => false,
  getPulse = () => ({ notes: [], events: [], loading: false, loaded: true }),
  storage = globalThis.localStorage,
  relayState,
  onSearch,
  onProfile,
  onNote = () => {},
  onFollow = () => {},
}) {
  const windowOptions = (key) => key === "notes" ? TRENDING_WINDOWS : WINDOWS;
  let incumbents = new Set();
  const WINDOW_KEY = "outkast-orbit-windows";
  const windows = { tags: 24, notes: 24 };
  try {
    const saved = JSON.parse(storage?.getItem(WINDOW_KEY) || "{}");
    for (const key of Object.keys(windows)) if (windowOptions(key).includes(saved[key])) windows[key] = saved[key];
  } catch {}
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

  // Everything the cards say comes from the web of trust (three levels): notes by people in it, and only the
  // reactions of people in it. What this client has already received is joined with what the pulse read.
  function webData() {
    const pulse = getPulse();
    const notes = new Map();
    for (const n of getNotes().values()) notes.set(n.id, n);
    for (const n of pulse.notes) notes.set(n.id, n);
    const events = new Map();
    for (const e of getEvents()) events.set(e.id, e);
    for (const e of pulse.events) events.set(e.id, e);
    return { notes: [...notes.values()], events: [...events.values()], loading: pulse.loading, loaded: pulse.loaded };
  }
  const entriesFor = (data, hours) =>
    webNotes({ notes: data.notes, events: data.events, isInWeb, isHidden, hours });

  const card = (name, title, windowKey) => {
    const node = el("section", "orbit-card");
    node.dataset.orbitCard = name;
    const head = el("div", "orbit-card-head");
    head.append(el("h3", "orbit-section-title", translate(title)));
    if (windowKey) {
      const group = el("div", "orbit-window");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", translate("Periodo"));
      for (const hours of windowOptions(windowKey)) {
        const button = el("button", "", hours + " h");
        button.type = "button";
        button.dataset.orbitWindow = windowKey + ":" + hours;
        button.setAttribute("aria-pressed", String(windows[windowKey] === hours));
        group.append(button);
      }
      head.append(group);
    }
    node.append(head);
    return node;
  };
  const status = (data, empty) =>
    el("p", "orbit-note", translate(data.loading && !data.loaded ? "Sto leggendo la tua rete di fiducia…" : empty));

  function noteRow({ note, likes, replies, reposts, zapCount }) {
    const li = el("li");
    const button = el("button", "orbit-link orbit-note-row");
    button.type = "button";
    button.dataset.orbitNote = note.id;
    const profile = getProfile(note.pubkey);
    const who = el("span", "orbit-person");
    who.insertAdjacentHTML("beforeend", avatar(note.pubkey, profile, { interactive: false }));
    who.append(el("span", "", profileName(note.pubkey, profile)));
    button.append(who);
    button.append(el("span", "orbit-excerpt", excerptOf(note.content, 140) || translate("Nota con allegati")));
    const stats = el("small", "orbit-stats");
    for (const [name, value, label] of [
      ["messages", replies, "risposte"],
      ["repost", reposts, "repost"],
      ["like", likes, "mi piace"],
      ["zap", zapCount, "zap verificati"],
    ]) {
      const part = el("span");
      part.title = value + " " + translate(label);
      part.insertAdjacentHTML("beforeend", icon(name, 14));
      part.append(String(value));
      stats.append(part);
    }
    button.append(stats);
    li.append(button);
    return li;
  }
  function followRow(key, posts) {
    const li = personRow(key, posts + " " + translate("note"));
    li.className = "orbit-row";
    const follow = el("button", "orbit-follow", translate("Segui"));
    follow.type = "button";
    follow.dataset.orbitFollow = key;
    follow.setAttribute("aria-label", translate("Segui") + " " + profileName(key, getProfile(key)));
    li.append(follow);
    return li;
  }

  function contextFor(view) {
    const out = [];
    if (FEED_VIEWS.has(view)) {
      if (!getIdentity()) {
        const s = card("hint", "Cosa sta succedendo");
        s.append(el("p", "orbit-note", translate("Connetti la tua identità: qui compaiono solo i temi, le note e le persone che muove la tua rete di fiducia.")));
        return [s];
      }
      const data = webData();

      const tagsCard = card("tags", "Cosa sta succedendo", "tags");
      const tags = trendingTags(entriesFor(data, windows.tags), { limit: 6 });
      if (tags.length) {
        const ul = el("ul", "orbit-list");
        for (const row of tags) ul.append(link({ label: "#" + row.tag, count: row.notes, tag: true, search: "#" + row.tag }));
        tagsCard.append(ul);
      } else tagsCard.append(status(data, "Nessun tema in comune nella tua rete in questo periodo."));
      out.push(tagsCard);

      const notesCard = card("notes", "Note in tendenza", "notes");
      const hot = trendingNotes({ entries: entriesFor(data, windows.notes), events: data.events, isInWeb, limit: 5, hours: windows.notes, getZap, isVerified, incumbents })
        // A row without a name yet would read "Utente Nostr": ask for the profile and show the row once known.
        .filter((row) => {
          if (getProfile(row.note.pubkey)) return true;
          requestProfile(row.note.pubkey);
          return false;
        });
      incumbents = new Set(hot.map((row) => row.note.id));
      if (hot.length) {
        const ul = el("ul", "orbit-list");
        for (const row of hot) ul.append(noteRow(row));
        notesCard.append(ul);
      } else notesCard.append(status(data, "Ancora nessuna nota con reazioni dalla tua rete in questo periodo."));
      out.push(notesCard);

      const peopleCard = card("people", "Persone da seguire");
      const people = recommendedPeople({
        entries: entriesFor(data, 24),
        follows: getFollows(),
        identity: getIdentity(),
        limit: 5,
      }).filter((row) => {
        if (getProfile(row.key)) return true;
        requestProfile(row.key);
        return false;
      });
      if (people.length) {
        const ul = el("ul", "orbit-list");
        for (const row of people) ul.append(followRow(row.key, row.posts));
        peopleCard.append(ul);
        peopleCard.append(el("p", "orbit-note", translate("Dalla tua rete allargata, per note pubblicate nelle ultime 24 ore.")));
      } else peopleCard.append(status(data, "Nessuna persona nuova da suggerire per ora."));
      out.push(peopleCard);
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
    const signature = JSON.stringify(windows) + sections.map((s) => s.textContent).join("|");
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
    const switcher = event.target.closest("[data-orbit-window]");
    if (switcher) {
      const [key, hours] = switcher.dataset.orbitWindow.split(":");
      if (key in windows && windowOptions(key).includes(Number(hours))) {
        windows[key] = Number(hours);
        if (key === "notes") incumbents.clear();
        try {
          storage?.setItem(WINDOW_KEY, JSON.stringify(windows));
        } catch {}
        render();
      }
      return;
    }
    const noteLink = event.target.closest("[data-orbit-note]");
    if (noteLink) return onNote(noteLink.dataset.orbitNote);
    const follow = event.target.closest("[data-orbit-follow]");
    if (follow) return onFollow(follow.dataset.orbitFollow);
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
