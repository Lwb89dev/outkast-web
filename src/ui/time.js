// Relative timestamps formatted by the platform (Intl): localized with no extra catalog strings.
import { getLocale } from "../i18n/index.js";

// Building an Intl formatter is far slower than using one, and every row asks for two: keep one per locale and style.
const formatters = new Map();
function formatter(Type, locale, options) {
  const key = Type.name + "|" + locale + "|" + JSON.stringify(options);
  let value = formatters.get(key);
  if (!value) {
    if (formatters.size > 32) formatters.clear();
    value = new Type(locale, options);
    formatters.set(key, value);
  }
  return value;
}
const SHORT_DATE = { day: "numeric", month: "short" };
const SHORT_DATE_YEAR = { day: "numeric", month: "short", year: "numeric" };
const RELATIVE = { numeric: "auto", style: "narrow" };
const FULL = { dateStyle: "full", timeStyle: "short" };

export function relativeTime(seconds, now = Date.now()) {
  const locale = getLocale();
  const diff = Math.round(seconds - now / 1000); // negative: in the past
  const abs = Math.abs(diff);
  const date = new Date(seconds * 1000);
  if (abs > 6 * 86400) {
    const sameYear = date.getFullYear() === new Date(now).getFullYear();
    return formatter(Intl.DateTimeFormat, locale, sameYear ? SHORT_DATE : SHORT_DATE_YEAR).format(date);
  }
  const fmt = formatter(Intl.RelativeTimeFormat, locale, RELATIVE);
  if (abs < 45) return fmt.format(0, "second");
  if (abs < 3600) return fmt.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return fmt.format(Math.round(diff / 3600), "hour");
  return fmt.format(Math.round(diff / 86400), "day");
}
export function timeMarkup(seconds) {
  if (!Number.isFinite(seconds)) return "";
  const date = new Date(seconds * 1000);
  const full = formatter(Intl.DateTimeFormat, getLocale(), FULL).format(date);
  return `<time class="note-time" data-ts="${seconds}" datetime="${date.toISOString()}" title="${full}">${relativeTime(seconds)}</time>`;
}
// One light timer refreshes every visible relative time instead of re-rendering rows.
let timer;
export function startTimeUpdates() {
  if (timer) return;
  const tick = () => {
    if (document.hidden) return;
    for (const node of document.querySelectorAll("time[data-ts]")) {
      const text = relativeTime(Number(node.dataset.ts));
      if (node.textContent !== text) node.textContent = text;
    }
  };
  timer = setInterval(tick, 30000);
  timer.unref?.();
  document.addEventListener("visibilitychange", tick);
}
