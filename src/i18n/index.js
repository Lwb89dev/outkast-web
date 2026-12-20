export const LANGUAGES = {
  bg: "Български",
  cs: "Čeština",
  da: "Dansk",
  de: "Deutsch",
  el: "Ελληνικά",
  en: "English",
  es: "Español",
  et: "Eesti",
  fi: "Suomi",
  fr: "Français",
  ga: "Gaeilge",
  hr: "Hrvatski",
  hu: "Magyar",
  it: "Italiano",
  lt: "Lietuvių",
  lv: "Latviešu",
  mt: "Malti",
  nl: "Nederlands",
  pl: "Polski",
  pt: "Português",
  ro: "Română",
  sk: "Slovenčina",
  sl: "Slovenščina",
  sv: "Svenska",
  zh: "中文",
  ja: "日本語",
  ru: "Русский",
};
export function detectLanguage(
  languages = globalThis.navigator?.languages || ["it"],
) {
  for (const candidate of languages) {
    const base = String(candidate).toLowerCase().split(/[-_]/)[0];
    if (LANGUAGES[base]) return base;
  }
  return "en";
}
let language = detectLanguage(),
  owner = "guest",
  dictionary = {},
  epoch = 0;
const normalized = (value) => String(value).replace(/\s+/g, " ").trim();
// Templates ("{0} ha reagito") are built from the loaded catalog, whose keys are the Italian source strings: the
// source list itself stays out of the startup bundle (Italian, the default, never needs it).
const buildPatterns = (keys) => keys
  .filter(
    (s) =>
      /\{\d+\}/.test(s) &&
      s.replace(/\{\d+\}/g, "").replace(/[^\p{L}]/gu, "").length >= 5 &&
      !/[<>]/.test(s),
  )
  .map((key) => {
    const slots = [];
    const regex = key
      .split(/(\{\d+\})/)
      .map((piece) => {
        if (/^\{\d+\}$/.test(piece)) {
          slots.push(piece);
          return "(.*?)";
        }
        return piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      })
      .join("");
    return { key, slots, regex: new RegExp("^" + regex + "$", "u") };
  })
  .sort((a, b) => b.key.length - a.key.length);
let patterns = [];
export function getLocale() {
  return language;
}
export function translate(value) {
  if (typeof value !== "string" || language === "it") return value;
  if (value.length > 4000) return value;
  const key = normalized(value);
  let output = dictionary[key];
  if (typeof output !== "string") {
    for (const pattern of patterns) {
      const match = key.match(pattern.regex);
      if (!match || typeof dictionary[pattern.key] !== "string") continue;
      const replacements = Object.fromEntries(
        pattern.slots.map((slot, i) => [slot, match[i + 1]]),
      );
      output = dictionary[pattern.key].replace(
        /\{\d+\}/g,
        (slot) => replacements[slot] ?? slot,
      );
      break;
    }
  }
  if (typeof output !== "string") return value;
  return (
    value.slice(0, value.indexOf(value.trim())) +
    output +
    (value.match(/\s*$/)?.[0] || "")
  );
}
const textStates = new WeakMap(),
  attrStates = new WeakMap();
const excluded =
  "[data-no-i18n], [data-user-content], script, style, code, pre, textarea, .article-content, .profile-bio, .profile-link, .profile-name, .handle, .conversation, .muted-entry > span";
let observer,
  queued = false;
export function localize(root = globalThis.document?.body) {
  if (!root) return;
  if (root.nodeType === 3) root = root.parentElement;
  if (!root || root.closest?.(excluded)) return;
  const doc = root.ownerDocument || root;
  const walker = doc.createTreeWalker(root, 4);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.parentElement || node.parentElement.closest(excluded)) continue;
    const current = node.nodeValue,
      old = textStates.get(node),
      base = old && current === old.output ? old.base : current;
    const output = translate(base);
    textStates.set(node, { base, output });
    if (output !== current) node.nodeValue = output;
  }
  for (const element of [
    root,
    ...root.querySelectorAll("[title],[placeholder],[aria-label],[alt]"),
  ]) {
    if (element.closest("[data-no-i18n],[data-user-content]")) continue;
    const state = attrStates.get(element) || {};
    for (const name of ["title", "placeholder", "aria-label", "alt"]) {
      if (!element.hasAttribute(name)) continue;
      const current = element.getAttribute(name),
        old = state[name],
        base = old && current === old.output ? old.base : current;
      const output = translate(base);
      state[name] = { base, output };
      if (output !== current) element.setAttribute(name, output);
    }
    attrStates.set(element, state);
  }
  const title = doc.querySelector("#page-title");
  if (title && doc.title !== title.textContent + " · OUTKAST")
    doc.title = title.textContent + " · OUTKAST";
}
export async function setLanguage(next, { persist = true } = {}) {
  if (!LANGUAGES[next]) next = detectLanguage();
  const token = ++epoch;
  let catalog = {};
  if (next !== "it")
    try {
      const response = await fetch("/locales/" + next + ".json", {
        credentials: "omit",
      });
      if (!response.ok) throw 0;
      catalog = await response.json();
    } catch {
      globalThis.document?.dispatchEvent(
        new CustomEvent("outkast-locale-error"),
      );
      return false;
    }
  if (token !== epoch) return false;
  language = next;
  dictionary = catalog;
  patterns = buildPatterns(Object.keys(catalog));
  if (persist)
    try {
      localStorage.setItem("outkast-language:" + owner, next);
    } catch {}
  if (globalThis.document) {
    document.documentElement.lang = next;
    localize();
    document.dispatchEvent(
      new CustomEvent("outkast-language", { detail: next }),
    );
  }
  return true;
}
export function languageControl() {
  return `<label class="language-setting">Lingua<select id="language-choice" data-no-i18n><option value="auto">Automatico / Auto</option>${Object.entries(
    LANGUAGES,
  )
    .map(
      ([key, label]) =>
        `<option value="${key}" ${key === language ? "selected" : ""}>${label}</option>`,
    )
    .join("")}</select></label>`;
}
export function initI18n() {
  const roots = new Set();
  const schedule = (records) => {
    for (const record of records) {
      if (record.type === "childList") {
        for (const node of record.addedNodes) roots.add(node);
      } else roots.add(record.target);
    }
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const batch = new Set([...roots]
        .map((n) => (n.nodeType === 3 ? n.parentElement : n))
        .filter((n) => n?.isConnected && n.nodeType === 1));
      roots.clear();
      observer.disconnect();
      for (const node of batch) {
        let parent = node.parentElement;
        while (parent && !batch.has(parent)) parent = parent.parentElement;
        if (!parent) localize(node);
      }
      observe();
    });
  };
  observer = new MutationObserver(schedule);
  const observe = () =>
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["title", "aria-label", "placeholder", "alt"],
    });
  observe();
  document.addEventListener("change", (event) => {
    if (event.target.id === "language-choice") {
      if (event.target.value === "auto") {
        try {
          localStorage.removeItem("outkast-language:" + owner);
        } catch {}
        setLanguage(detectLanguage(), { persist: false });
      } else setLanguage(event.target.value);
    }
  });
  const switchOwner = (identity) => {
    owner = identity || "guest";
    let selected;
    try {
      selected = localStorage.getItem("outkast-language:" + owner);
    } catch {}
    setLanguage(LANGUAGES[selected] ? selected : detectLanguage(), {
      persist: false,
    });
  };
  globalThis.addEventListener("outkast-identity", (event) =>
    switchOwner(event.detail.identity),
  );
  switchOwner(null);
}
