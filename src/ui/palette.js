// Command palette (Ctrl/Cmd+K): one place to jump to a page, a person, a note, a hashtag or a
// Nostr identifier, or to launch a network search. Local data only until the user chooses to
// search; recent searches stay in this browser. Async lookups carry a generation token so a slow
// answer for an old query can never overwrite the results for the current one.
import { icon } from "./icons.js";
import { avatar } from "./profile-card.js";
import { profileName } from "../services/profiles.js";
import { translate } from "../i18n/index.js";
import { hashtagsOf } from "./orbit.js";
import { nip19 } from "nostr-tools";

const RECENT_KEY = "outkast-recent-searches:v1";
const fold = (value) => String(value || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const loadRecent = () => {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_KEY));
    return Array.isArray(value) ? value.filter((v) => typeof v === "string").slice(0, 10) : [];
  } catch {
    return [];
  }
};
const saveRecent = (list) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 10)));
  } catch {}
};

export function createPalette({ getProfiles, getNotes, getFollows, pages, isHidden, onPage, onProfile, onThread, onSearch, onArticle, resolveName }) {
  let dialog, input, list, status;
  let items = [];
  let active = 0;
  let generation = 0;
  let opener = null;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  function remember(query) {
    const q = query.trim();
    if (!q) return;
    saveRecent([q, ...loadRecent().filter((v) => v.toLowerCase() !== q.toLowerCase())]);
  }

  function decodeReference(query) {
    const text = query.trim().replace(/^nostr:/, "");
    if (!/^(npub|nprofile|nevent|note|naddr)1[023456789acdefghjklmnpqrstuvwxyz]+$/.test(text)) return null;
    try {
      const decoded = nip19.decode(text);
      if (decoded.type === "npub") return { kind: "profile", key: decoded.data };
      if (decoded.type === "nprofile") return { kind: "profile", key: decoded.data.pubkey };
      if (decoded.type === "note") return { kind: "note", id: decoded.data };
      if (decoded.type === "nevent") return { kind: "note", id: decoded.data.id };
      if (decoded.type === "naddr" && [30023, 34550].includes(decoded.data.kind)) return { kind: "address", value: text, article: decoded.data.kind === 30023 };
    } catch {}
    return null;
  }

  function build(query) {
    const q = fold(query.trim());
    const groups = [];
    const push = (title, entries) => entries.length && groups.push({ title, entries });

    if (!q) {
      const recent = loadRecent();
      push("Ricerche recenti", recent.map((text) => ({ label: text, icon: "clock", run: () => onSearch(text), recent: true })));
      push("Vai a", pages.map(([id, iconName, label]) => ({ label, icon: iconName, run: () => onPage(id) })));
      return groups;
    }

    const reference = decodeReference(query);
    if (reference) {
      push("Apri", [
        reference.kind === "profile"
          ? { label: translate("Apri profilo"), hint: profileName(reference.key, getProfiles().get(reference.key)), icon: "profile", run: () => onProfile(reference.key) }
          : reference.kind === "note"
            ? { label: translate("Apri conversazione"), icon: "messages", run: () => onThread(reference.id) }
            : { label: translate(reference.article ? "Apri articolo" : "Apri community"), icon: reference.article ? "articles" : "users", run: () => onArticle(reference.value, reference.article) },
      ]);
    }
    if (/^[a-z0-9._-]+@[^\s:@/]+\.[^\s:@/]+$/i.test(query.trim())) {
      push("Apri", [{ label: translate("Apri") + " " + query.trim(), icon: "at", run: () => onSearch(query.trim()) }]);
    }

    push("Pagine", pages.filter(([, , label]) => fold(label).includes(q)).slice(0, 4).map(([id, iconName, label]) => ({ label, icon: iconName, run: () => onPage(id) })));

    const follows = getFollows();
    const people = [];
    for (const [key, profile] of getProfiles()) {
      const name = profileName(key, profile);
      const haystack = fold([name, profile?.name, profile?.nip05].filter(Boolean).join(" "));
      if (haystack.includes(q)) people.push({ key, name, profile, score: (follows.has(key) ? 0 : 1) + (fold(name).startsWith(q) ? 0 : 2) });
      if (people.length > 60) break;
    }
    people.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
    push("Persone", people.slice(0, 5).map(({ key, name, profile }) => ({ label: name, hint: profile?.nip05 || "", avatar: { key, profile }, run: () => onProfile(key) })));

    if (q.startsWith("#") || q.length >= 2) {
      const wanted = q.replace(/^#/, "");
      const counts = new Map();
      for (const note of getNotes().values()) {
        if (isHidden(note)) continue;
        for (const tag of hashtagsOf(note)) if (fold(tag).startsWith(wanted)) counts.set(tag, (counts.get(tag) || 0) + 1);
      }
      push("Hashtag", [...counts].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([tag, count]) => ({ label: "#" + tag, hint: String(count), icon: "hash", run: () => onSearch("#" + tag) })));
    }

    if (q.length >= 3 && !q.startsWith("#")) {
      const found = [];
      for (const note of getNotes().values()) {
        if (found.length >= 4) break;
        if (isHidden(note)) continue;
        if (fold(note.content).includes(q)) found.push(note);
      }
      push("Note", found.map((note) => {
        const text = note.content.replace(/https?:\/\/\S+|nostr:\S+/g, "").replace(/\s+/g, " ").trim();
        const at = fold(text).indexOf(q);
        return { label: text.slice(Math.max(0, at - 24), Math.max(0, at - 24) + 90) || "…", hint: profileName(note.pubkey, getProfiles().get(note.pubkey)), icon: "messages", run: () => onThread(note.id) };
      }));
    }

    groups.push({ title: "Rete", entries: [{ label: translate("Cerca su Nostr") + ": " + query.trim(), icon: "search", run: () => onSearch(query.trim()), always: true }] });
    return groups;
  }

  function paint(groups) {
    list.replaceChildren();
    items = [];
    let optionId = 0;
    for (const group of groups) {
      const heading = el("li", "palette-group", translate(group.title));
      heading.setAttribute("role", "presentation");
      list.append(heading);
      for (const entry of group.entries) {
        const li = el("li", "palette-item");
        li.id = "palette-option-" + optionId++;
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", "false");
        if (entry.avatar) li.insertAdjacentHTML("beforeend", avatar(entry.avatar.key, entry.avatar.profile, { interactive: false }));
        else li.insertAdjacentHTML("beforeend", `<span class="palette-icon">${icon(entry.icon || "search", 18)}</span>`);
        const copy = el("span", "palette-copy");
        copy.append(el("span", "palette-label", entry.label));
        if (entry.hint) copy.append(el("small", "", entry.hint));
        li.append(copy);
        if (entry.recent) {
          const forget = el("button", "palette-forget");
          forget.type = "button";
          forget.tabIndex = -1;
          forget.setAttribute("aria-label", translate("Rimuovi dalle ricerche recenti"));
          forget.innerHTML = icon("close", 14);
          forget.addEventListener("mousedown", (event) => event.preventDefault());
          forget.addEventListener("click", (event) => {
            event.stopPropagation();
            saveRecent(loadRecent().filter((v) => v !== entry.label));
            update();
          });
          li.append(forget);
        }
        li.addEventListener("mousemove", () => select(items.indexOf(item), false));
        li.addEventListener("click", () => choose(item));
        const item = { ...entry, node: li };
        items.push(item);
        list.append(li);
      }
    }
    select(Math.min(active, items.length - 1), false);
    status.textContent = items.length ? `${items.length} ${translate("risultati")}` : translate("Nessun risultato");
  }

  function select(index, scroll = true) {
    if (!items.length) return;
    active = (index + items.length) % items.length;
    items.forEach((item, i) => item.node.setAttribute("aria-selected", String(i === active)));
    input.setAttribute("aria-activedescendant", items[active].node.id);
    if (scroll) items[active].node.scrollIntoView({ block: "nearest" });
  }

  function choose(item) {
    if (!item) return;
    if (input.value.trim() && (item.always || item.recent)) remember(item.recent ? item.label : input.value);
    close();
    item.run();
  }

  async function update() {
    const token = ++generation;
    const query = input.value;
    active = 0;
    paint(build(query));
    // Name@domain lookups are the only network step; stale answers are dropped.
    const trimmed = query.trim();
    if (/^[a-z0-9._-]+@[^\s:@/]+\.[^\s:@/]+$/i.test(trimmed) && resolveName) {
      try {
        const result = await resolveName(trimmed);
        if (token !== generation || !result?.pubkey) return;
        const groups = build(query);
        groups.unshift({ title: "Persone", entries: [{ label: profileName(result.pubkey, getProfiles().get(result.pubkey)), hint: trimmed, avatar: { key: result.pubkey, profile: getProfiles().get(result.pubkey) }, run: () => onProfile(result.pubkey) }] });
        paint(groups);
      } catch {}
    }
  }

  function ensure() {
    if (dialog) return;
    dialog = el("dialog", "palette");
    dialog.setAttribute("aria-label", translate("Cerca su Nostr"));
    const box = el("div", "palette-box");
    const field = el("div", "palette-field");
    field.insertAdjacentHTML("beforeend", icon("search", 20));
    input = el("input");
    input.type = "text";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-controls", "palette-list");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-label", translate("Cerca su Nostr"));
    input.placeholder = translate("Cerca persone, note, #hashtag o incolla un riferimento Nostr");
    input.autocomplete = "off";
    input.spellcheck = false;
    input.maxLength = 500;
    field.append(input, el("kbd", "", "Esc"));
    list = el("ul", "palette-list");
    list.id = "palette-list";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", translate("Risultati"));
    status = el("div", "sr-only");
    status.setAttribute("role", "status");
    const foot = el("div", "palette-foot");
    foot.append(el("span", "", "↑↓ " + translate("scegli")), el("span", "", "↵ " + translate("apri")), el("span", "", "Esc " + translate("chiudi")));
    box.append(field, list, status, foot);
    dialog.append(box);
    input.addEventListener("input", update);
    input.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (event.key === "ArrowDown") select(active + 1);
      else if (event.key === "ArrowUp") select(active - 1);
      else if (event.key === "Home" && event.ctrlKey) select(0);
      else if (event.key === "Enter") choose(items[active]);
      else return;
      event.preventDefault();
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) close();
    });
    dialog.addEventListener("close", () => {
      generation++;
      opener?.focus?.({ preventScroll: true });
    });
    document.body.append(dialog);
  }

  function open() {
    ensure();
    if (dialog.open) {
      input.select();
      return;
    }
    opener = document.activeElement;
    input.value = "";
    active = 0;
    dialog.showModal();
    update();
    input.focus();
  }
  function close() {
    if (dialog?.open) dialog.close();
  }
  window.addEventListener("outkast-palette", open);
  return { open, close, remember, clearRecent: () => saveRecent([]) };
}
