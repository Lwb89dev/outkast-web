import * as nip19 from "nostr-tools/nip19";
export function createPersonResolver({ getProfiles, discover, ingest }) {
  return async function resolve(value) {
    value = String(value).trim();
    if (/^[a-f0-9]{64}$/.test(value)) return value;
    if (/^(nostr:)?(?:npub|nprofile)1/.test(value)) {
      try { const decoded = nip19.decode(value.replace(/^nostr:/, "")); return decoded.type === "npub" ? decoded.data : decoded.data.pubkey; }
      catch { throw new Error("Identità pubblica non valida."); }
    }
    const name = value.replace(/^@/, "");
    if (/^[^@\s]+@[^@\s]+$/.test(name)) return (await discover.resolve(name)).pubkey;
    const matches = [...getProfiles()].filter(([, p]) => [p.name, p.display_name].some((v) => typeof v === "string" && v.toLowerCase() === name.toLowerCase()));
    if (matches.length === 1) return matches[0][0];
    if (matches.length > 1) throw new Error("Più persone usano questo nome. Usa il loro identificativo NIP-05.");
    const people = await discover.searchPeople(name);
    const exact = people.filter(({ profile: p }) => [p.name, p.display_name].some((v) => typeof v === "string" && v.toLowerCase() === name.toLowerCase()));
    if (exact.length !== 1) throw new Error(exact.length ? "Nome ambiguo: usa un identificativo NIP-05." : "Persona non trovata sui relay selezionati.");
    ingest?.(exact[0]); return exact[0].pubkey;
  };
}
