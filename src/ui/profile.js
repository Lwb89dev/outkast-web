import { avatar } from "./profile-card.js";
import { identityLabel } from "./identity.js";
import { escapeHtml as esc, renderText } from "../lib/content.js";
import { publicNetworkUrl, safeWebUrl } from "../lib/safe-url.js";
export const PROFILE_FIELDS = [
  ["display_name", "Nome visualizzato"], ["name", "Nome utente"], ["about", "Bio"],
  ["picture", "URL immagine profilo"], ["banner", "URL copertina"], ["website", "Sito web"],
  ["location", "Località"], ["pronouns", "Pronomi"], ["birthday", "Compleanno"],
  ["nip05", "Indirizzo NIP-05"], ["lud16", "Indirizzo Lightning"], ["lud06", "LNURL Lightning"],
];
export function profileDetails(key, profile, actions = "") {
  const cover = publicNetworkUrl(profile.banner), website = safeWebUrl(profile.website);
  const known = new Set(PROFILE_FIELDS.map(([key]) => key));
  const extra = Object.entries(profile).filter(([key, value]) => !known.has(key) && typeof value === "string" && value && !/^npub1/.test(value)).slice(0, 20);
  return `${cover ? `<img class="profile-cover" data-avatar-src="${esc(cover)}" alt="Copertina del profilo" loading="lazy" referrerpolicy="no-referrer">` : '<div class="profile-cover profile-cover-empty"></div>'}
  <div class="profile-identity">${avatar(key, profile, { large: true, zoom: true })}<div class="profile-name"><h3>${identityLabel(key, profile)}</h3>${profile.name ? `<p class="handle" data-user-content>@${esc(profile.name)}</p>` : ""}</div>${actions}</div>
  ${profile.about ? `<div class="profile-bio" data-user-content>${renderText(profile.about)}</div>` : ""}
  <dl class="profile-facts">${typeof profile.nip05 === "string" && profile.nip05 ? `<div><dt>Identificativo NIP-05</dt><dd data-user-content>${esc(profile.nip05)} <span id="nip05-status" role="status"></span></dd></div>` : ""}${profile.location ? `<div><dt>Località</dt><dd data-user-content>${esc(profile.location)}</dd></div>` : ""}${profile.pronouns ? `<div><dt>Pronomi</dt><dd data-user-content>${esc(profile.pronouns)}</dd></div>` : ""}${profile.birthday ? `<div><dt>Compleanno</dt><dd data-user-content>${esc(profile.birthday)}</dd></div>` : ""}${website ? `<div><dt>Sito web</dt><dd><a href="${esc(website)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" data-user-content>${esc(new URL(website).hostname)}</a></dd></div>` : ""}${profile.lud16 || profile.lud06 ? `<div><dt>Lightning</dt><dd data-user-content>${esc(profile.lud16 || profile.lud06)}</dd></div>` : ""}${profile.bot === true || profile.bot === "true" ? '<div><dt>Account</dt><dd>Automatizzato</dd></div>' : ""}${extra.map(([key, value]) => `<div><dt data-user-content>${esc(key)}</dt><dd data-user-content>${esc(value.slice(0, 1000))}</dd></div>`).join("")}</dl>`;
}
