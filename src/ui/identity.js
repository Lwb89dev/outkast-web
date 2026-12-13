import { profileName } from "../services/profiles.js";
import { escapeHtml } from "../lib/content.js";
import { getPreferences } from "../services/preferences.js";
import { BoundedMap } from "../lib/bounded-collections.js";
const verified = new BoundedMap(1000), pending = new Set();
let verify, running = 0;
const queue = new Map();
export function identityLabel(key, profile) {
  const identifier = typeof profile?.nip05 === "string" ? profile.nip05 : "";
  return `<span data-profile-name="${key}" data-user-content>${escapeHtml(profileName(key, profile))}</span>${identifier ? `<span class="nip05-badge" data-nip05-key="${key}" data-nip05-identifier="${escapeHtml(identifier)}" role="img" aria-label="Identificativo NIP-05 verificato" hidden><svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="m3 8 3 3 7-7" fill="none" stroke="currentColor" stroke-width="2.5"/></svg></span>` : ""}`;
}
function paint() {
  for (const badge of document.querySelectorAll("[data-nip05-key]")) {
    const id = badge.dataset.nip05Identifier + ":" + badge.dataset.nip05Key;
    const cached = verified.get(id);
    badge.hidden = !(cached?.valid && cached.expires > Date.now());
    if (!badge.hidden) badge.title = badge.dataset.nip05Identifier;
    if (getPreferences().nip05Verification && (!cached || cached.expires <= Date.now()) && !pending.has(id) && queue.size < 200) {
      pending.add(id); queue.set(id, [badge.dataset.nip05Identifier, badge.dataset.nip05Key]);
    }
  }
  pump();
}
function pump() {
  if (!verify) return;
  while (running < 2 && queue.size) {
    const [id, args] = queue.entries().next().value; queue.delete(id); running++;
    Promise.resolve().then(() => verify(...args)).then((valid) => verified.set(id, { valid: !!valid, expires: Date.now() + 300000 }), () => verified.set(id, { valid: false, expires: Date.now() + 30000 })).finally(() => { running--; pending.delete(id); paint(); window.dispatchEvent(new CustomEvent("outkast-nip05")); });
  }
}
export function cachedVerifiedIdentity(key, profile) {
  const result = profile?.nip05 && verified.get(profile.nip05 + ":" + key);
  return !!result?.valid && result.expires > Date.now();
}
export function verifiedIdentity(key, profile) {
  if (!profile?.nip05) return false;
  const id = profile.nip05 + ":" + key, result = verified.get(id);
  if ((!result || result.expires <= Date.now()) && !pending.has(id) && queue.size < 200) {
    pending.add(id); queue.set(id, [profile.nip05, key]); pump();
  }
  return !!result?.valid && result.expires > Date.now();
}
export function initIdentityBadges(verifyIdentifier) {
  verify = verifyIdentifier;
  let scheduled = false;
  const schedule = () => { if (scheduled) return; scheduled = true; requestAnimationFrame(() => { scheduled = false; paint(); }); };
  new MutationObserver((records) => {
    if (records.some((r) => [...r.addedNodes].some((n) => n.nodeType === 1))) schedule();
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener("outkast-preferences", schedule); paint();
}
