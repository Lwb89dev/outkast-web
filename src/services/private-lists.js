import * as nip19 from "nostr-tools/nip19";
export function listIds(value, type) {
  const inputs = value.split(/\s+/).filter(Boolean);
  if (inputs.length > 2000) throw new Error("Massimo 2000 elementi per lista.");
  return [
    ...new Set(
      inputs.map((s) => {
        if (type === "a" && /^(30023|34550):[a-f0-9]{64}:/.test(s)) return s;
        if (/^[a-f0-9]{64}$/.test(s) && type !== "a") return s;
        const d = nip19.decode(s.replace(/^nostr:/, ""));
        if (
          type === "a" &&
          d.type === "naddr" &&
          [30023, 34550].includes(d.data.kind)
        )
          return `${d.data.kind}:${d.data.pubkey}:${d.data.identifier}`;
        if (type === "p" && d.type === "npub") return d.data;
        if (type === "e" && d.type === "note") return d.data;
        if (type === "e" && d.type === "nevent") return d.data.id;
        throw new Error(
          "Usa chiavi pubbliche o riferimenti Nostr validi, mai chiavi private.",
        );
      }),
    ),
  ];
}
export async function unlockList(event, identity, signer) {
  if (!event?.content) return [];
  const api = event.content.includes("?iv=") ? signer.nip04 : signer.nip44;
  if (!api)
    throw new Error("Il signer non supporta la cifratura di questa lista.");
  const tags = JSON.parse(await api.decrypt(identity, event.content));
  if (
    !Array.isArray(tags) ||
    tags.some((t) => !Array.isArray(t) || t.some((v) => typeof v !== "string"))
  )
    throw new Error("Lista privata non valida.");
  return tags;
}
export async function listTemplate({
  kind,
  type,
  publicIds,
  privateIds,
  existing,
  privateTags,
  identity,
  signer,
}) {
  const merge = (tags, ids) => [
    ...tags.filter((t) => t[0] !== type),
    ...[...new Set(ids)].map((id) => [type, id]),
  ];
  const tags = merge(existing?.tags || [], publicIds),
    hidden = merge(privateTags, privateIds);
  const content = hidden.length
    ? await signer.nip44.encrypt(identity, JSON.stringify(hidden))
    : "";
  return {
    kind,
    pubkey: identity,
    created_at: Math.max(
      Math.floor(Date.now() / 1000),
      (existing?.created_at || 0) + 1,
    ),
    tags,
    content,
  };
}
