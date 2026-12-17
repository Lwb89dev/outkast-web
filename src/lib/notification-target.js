import * as nip19 from "nostr-tools/nip19";
export function notificationTarget(event) {
  const root = event.tags.find(
    (t) => t[0] === "A" || (t[0] === "a" && t[1].startsWith("34550:")),
  )?.[1];
  if (root) {
    const [kind, pubkey, ...identifier] = root.split(":");
    if (["30023", "34550"].includes(kind) && /^[a-f0-9]{64}$/.test(pubkey))
      return {
        page: kind === "30023" ? "article" : "community",
        id: nip19.naddrEncode({
          kind: Number(kind),
          pubkey,
          identifier: identifier.join(":"),
        }),
      };
  }
  if (event.kind === 1)
    return /^[a-f0-9]{64}$/.test(event.id || "") ? { page: "thread", id: event.id } : null;
  const eTags = (event.tags || []).filter((t) => t[0] === "e" && /^[a-f0-9]{64}$/.test(t[1] || ""));
  // NIP-25 reactions (kind 7) and NIP-18 reposts (kind 6) append the target event as the last e tag.
  const id = [6, 7].includes(event.kind) ? eTags.at(-1)?.[1] : eTags[0]?.[1];
  return id ? { page: "thread", id } : null;
}
