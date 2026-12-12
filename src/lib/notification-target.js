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
  const id =
    event.kind === 1 ? event.id : event.tags.find((t) => t[0] === "e")?.[1];
  return /^[a-f0-9]{64}$/.test(id || "") ? { page: "thread", id } : null;
}
