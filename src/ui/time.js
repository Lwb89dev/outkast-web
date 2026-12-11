// Relative timestamps formatted by the platform (Intl): localized with no extra catalog strings.
import { getLocale } from "../i18n/index.js";

export function relativeTime(seconds, now = Date.now()) {
  const locale = getLocale();
  const diff = Math.round(seconds - now / 1000); // negative: in the past
  const abs = Math.abs(diff);
  const date = new Date(seconds * 1000);
  if (abs > 6 * 86400) {
    const sameYear = date.getFullYear() === new Date(now).getFullYear();
    return date.toLocaleDateString(locale, sameYear ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
  }
  const fmt = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "narrow" });
  if (abs < 45) return fmt.format(0, "second");
  if (abs < 3600) return fmt.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return fmt.format(Math.round(diff / 3600), "hour");
  return fmt.format(Math.round(diff / 86400), "day");
}
export function timeMarkup(seconds) {
  if (!Number.isFinite(seconds)) return "";
  const date = new Date(seconds * 1000);
  const full = date.toLocaleString(getLocale(), { dateStyle: "full", timeStyle: "short" });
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
