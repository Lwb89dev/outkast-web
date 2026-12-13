// Classic blocking script (a few hundred bytes): applies the saved appearance before first paint so
// light/OLED users never see a dark flash. src/ui/appearance.js owns the same keys and values.
(function () {
  var root = document.documentElement;
  var defaults = { theme: "dark", density: "comfortable", motion: "system", effects: "full", transparency: "full" };
  var allowed = {
    theme: ["dark", "light", "oled", "system", "pixel-light", "pixel-dark"],
    density: ["comfortable", "compact"],
    motion: ["system", "reduced"],
    effects: ["full", "reduced"],
    transparency: ["full", "reduced"],
  };
  var state = {};
  for (var name in defaults) {
    var value = null;
    try {
      value = localStorage.getItem("outkast-ui-" + name);
    } catch (e) {}
    state[name] = allowed[name].indexOf(value) >= 0 ? value : defaults[name];
  }
  var theme = state.theme;
  if (theme === "system") theme = window.matchMedia && matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  root.dataset.theme = theme;
  root.dataset.density = state.density;
  root.dataset.motion = state.motion;
  root.dataset.effects = state.effects;
  root.dataset.transparency = state.transparency;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = { light: "#F3F0EA", oled: "#000000", dark: "#090A0B", "pixel-light": "#F4F0D8", "pixel-dark": "#111827" }[theme];
})();
