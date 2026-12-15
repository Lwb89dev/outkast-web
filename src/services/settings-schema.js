import { DEFAULT_PREFERENCES, getPreferences, updatePreferences } from "./preferences.js";
// Functional settings contract. Presentation, themes and layout belong to the
// Underground Glass redesign; no protocol or cryptographic work lives in it.
export const SETTINGS_SCHEMA = [
  { section:"appearance", key:"textSize", label:"Dimensione del testo", type:"select", options:[0,16,20,28,32] },
  { section:"appearance", key:"badgeMode", label:"Stile badge NIP-05", type:"select", options:["solid","gradient"] },
  { section:"appearance", key:"badgeColor", label:"Colore badge", type:"color" },
  { section:"appearance", key:"badgeColorB", label:"Secondo colore badge", type:"color" },
  { section:"filters", key:"mutedTags", label:"Hashtag silenziati", type:"lines" },
  { section:"filters", key:"mutedWords", label:"Parole silenziate", type:"lines" },
  { section:"filters", key:"nsfw", label:"Contenuti NSFW o sensibili", type:"select", options:["blur","hide","show"] },
  { section:"filters", key:"articleLanguage", label:"Lingua degli articoli", type:"language", allowAll:true },
  { section:"relays", key:"mediaServers", label:"Server Blossom", type:"urls", maximum:4 },
  { section:"preferences", key:"groupNotifications", label:"Raggruppa notifiche", type:"boolean" },
  { section:"preferences", key:"threadMentions", label:"Notifica risposte nelle conversazioni in cui sei menzionato", type:"boolean" },
  { section:"preferences", key:"bookmarksVisibility", label:"Visibilità dei nuovi segnalibri", type:"select", options:["local","private","public"] },
  { section:"preferences", key:"zapAmount", label:"Importo zap predefinito", type:"number", minimum:1, maximum:1000000 },
  { section:"preferences", key:"zapPresets", label:"Importi rapidi zap", type:"numbers", maximumItems:8 },
  { section:"preferences", key:"customFeeds", label:"Feed personalizzati", type:"feeds", maximumItems:20 },
  { section:"privacy", key:"nip05Verification", label:"Verifica automaticamente gli identificativi NIP-05", type:"boolean" },
  { section:"privacy", key:"followerIndex", label:"Conteggio follower tramite Nostrich", type:"boolean" },
  { section:"console", key:"developerMode", label:"Diagnostica locale", type:"boolean" },
];
export const SETTINGS_ACTIONS = [
  "manage-relays", "manage-inbox-relays", "manage-private-lists", "manage-blocked-people",
  "manage-chat-requests", "clear-public-profiles", "clear-offline-shell", "refresh-diagnostics", "reset-preferences",
];
export function saveSetting(key, value) {
  const definition = SETTINGS_SCHEMA.find((item) => item.key === key);
  if (!definition) throw new Error("Impostazione sconosciuta.");
  if (definition.type === "boolean" && typeof value !== "boolean") throw new Error("Valore booleano richiesto.");
  if (definition.options && !definition.options.includes(definition.type === "select" && typeof definition.options[0] === "number" ? Number(value) : value)) throw new Error("Valore non ammesso.");
  updatePreferences({ [key]:value });
  return getPreferences()[key];
}
export function resetPreferences() { updatePreferences(DEFAULT_PREFERENCES); }
export function zapDefaults() { const prefs = getPreferences(); return { amount:prefs.zapAmount, presets:[...prefs.zapPresets] }; }
export function preferredMediaServer(storage = globalThis.localStorage) {
  if (getPreferences().mediaServers.length) return getPreferences().mediaServers[0];
  try { return storage?.getItem("outkast-blossom-server") || ""; } catch { return ""; }
}
export function saveCustomFeed(name, query) {
  if (!String(name).trim() || !String(query).trim()) throw new Error("Inserisci nome e ricerca del feed.");
  const feeds = getPreferences().customFeeds.filter((feed) => feed.name !== name);
  if (feeds.length >= 20) throw new Error("Hai raggiunto il limite dei feed salvati.");
  updatePreferences({ customFeeds:[...feeds,{ name:String(name).trim(), query:String(query).trim() }] });
}
export function removeCustomFeed(name) { updatePreferences({ customFeeds:getPreferences().customFeeds.filter((feed) => feed.name !== name) }); }
export async function clearOfflineShell(cacheStorage = globalThis.caches) {
  if (!cacheStorage) return 0;
  const names = (await cacheStorage.keys()).filter((name) => name.startsWith("outkast-shell-"));
  await Promise.all(names.map((name) => cacheStorage.delete(name))); return names.length;
}
export function publicDiagnostics({ store, pool, profiles, notesCount = 0 }) {
  // Counts only: never export event content, DMs, signing material, URI query
  // parameters, NWC tokens, profile keys or localStorage values.
  const connections = [...(pool.listConnectionStatus?.() || new Map()).values()];
  return { events:store.events.size, eventChars:store.sizeChars, profiles:profiles.size,
    notes:notesCount, relayConnections:connections.length, connectedRelays:connections.filter(Boolean).length,
    online:globalThis.navigator?.onLine ?? null };
}
