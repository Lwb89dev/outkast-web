// Appearance preferences: local to this browser, never synced, never touching identity.
// Applied at import time so the first paint already has the right theme.
const PREFIX = "outkast-ui-";
const schema = {
  theme: { values: ["dark", "light", "oled", "system"], fallback: "dark" },
  density: { values: ["comfortable", "compact"], fallback: "comfortable" },
  rail: { values: ["auto", "expanded", "collapsed"], fallback: "auto" },
  orbit: { values: ["on", "off"], fallback: "on" },
  motion: { values: ["system", "reduced"], fallback: "system" },
  effects: { values: ["full", "reduced"], fallback: "full" },
  transparency: { values: ["full", "reduced"], fallback: "full" },
};
const textSizes = [90, 100, 110, 120];

function read(name) {
  try {
    return localStorage.getItem(PREFIX + name);
  } catch {
    return null;
  }
}
function load() {
  const state = {};
  for (const [name, { values, fallback }] of Object.entries(schema)) {
    const value = read(name);
    state[name] = values.includes(value) ? value : fallback;
  }
  const size = Number(read("text-size"));
  state.textSize = textSizes.includes(size) ? size : 100;
  return state;
}
let state = load();
const system = globalThis.matchMedia?.("(prefers-color-scheme: light)");

export function resolvedTheme() {
  if (state.theme !== "system") return state.theme;
  return system?.matches ? "light" : "dark";
}
function apply() {
  const root = document.documentElement;
  const theme = resolvedTheme();
  root.dataset.theme = theme;
  root.dataset.density = state.density;
  root.dataset.motion = state.motion;
  root.dataset.effects = state.effects;
  root.dataset.transparency = state.transparency;
  root.style.setProperty("--text-scale", String(state.textSize / 100));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = { light: "#F3F0EA", oled: "#000000", dark: "#090A0B" }[theme];
}
export function getAppearance() {
  return { ...state };
}
export function setAppearance(patch) {
  for (const [name, value] of Object.entries(patch)) {
    if (name === "textSize") {
      if (!textSizes.includes(Number(value))) continue;
      state.textSize = Number(value);
      try {
        localStorage.setItem(PREFIX + "text-size", String(state.textSize));
      } catch {}
    } else if (schema[name]?.values.includes(value)) {
      state[name] = value;
      try {
        localStorage.setItem(PREFIX + name, value);
      } catch {}
    }
  }
  apply();
  globalThis.dispatchEvent?.(new CustomEvent("outkast-appearance", { detail: getAppearance() }));
}
// Light ↔ dark quick toggle used by the rail and sheet buttons.
export function toggleTheme() {
  setAppearance({ theme: resolvedTheme() === "light" ? "dark" : "light" });
}
system?.addEventListener?.("change", () => {
  if (state.theme === "system") {
    apply();
    globalThis.dispatchEvent?.(new CustomEvent("outkast-appearance", { detail: getAppearance() }));
  }
});
apply();

// --- Settings section ------------------------------------------------------------------------
const choice = (name, label, options) =>
  `<fieldset class="choice-group" data-appearance="${name}"><legend>${label}</legend><div class="choice-row" role="radiogroup" aria-label="${label}">${options
    .map(([value, text]) => `<button type="button" role="radio" data-value="${value}" aria-checked="${String(state[name]) === String(value)}">${text}</button>`)
    .join("")}</div></fieldset>`;
export function appearanceMarkup() {
  return `<section class="panel appearance-settings"><h3>Aspetto</h3><p class="search-help">Queste preferenze restano solo in questo browser.</p>
  ${choice("theme", "Tema", [["dark", "Underground Glass"], ["light", "Chiaro"], ["oled", "OLED nero"], ["system", "Sistema"]])}
  ${choice("density", "Densità del feed", [["comfortable", "Comoda"], ["compact", "Compatta"]])}
  ${choice("textSize", "Dimensione del testo", [[90, "Piccola"], [100, "Normale"], [110, "Grande"], [120, "Molto grande"]])}
  ${choice("rail", "Navigazione laterale", [["auto", "Automatica"], ["expanded", "Estesa"], ["collapsed", "Compatta"]])}
  ${choice("orbit", "Pannello Orbit", [["on", "Visibile"], ["off", "Nascosto"]])}
  ${choice("motion", "Animazioni", [["system", "Come il sistema"], ["reduced", "Ridotte"]])}
  ${choice("effects", "Effetti visivi", [["full", "Completi"], ["reduced", "Ridotti"]])}
  ${choice("transparency", "Trasparenze", [["full", "Vetro"], ["reduced", "Superfici piene"]])}
  </section>`;
}
export function bindAppearance(root) {
  root.querySelectorAll("[data-appearance]").forEach((group) => {
    group.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-value]");
      if (!button) return;
      setAppearance({ [group.dataset.appearance]: button.dataset.value });
      group.querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b === button)));
    });
    // Roving arrow keys inside the radiogroup.
    group.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      const buttons = [...group.querySelectorAll("button")];
      const next = buttons[(buttons.indexOf(document.activeElement) + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length];
      next?.focus();
      next?.click();
      event.preventDefault();
    });
  });
}
