import * as nip19 from "nostr-tools/nip19";
export function emptyDraft() {
  return { text: "", reply: null, attachments: [], sensitive: false };
}
export function readDraft(storage, identity) {
  try {
    const d = JSON.parse(
      storage.getItem("outkast-draft:" + (identity || "guest")),
    );
    if (!d || typeof d.text !== "string") return emptyDraft();
    return {
      text: d.text,
      sensitive: d.sensitive === true,
      reply:
        d.reply &&
        /^[a-f0-9]{64}$/.test(d.reply.id) &&
        /^[a-f0-9]{64}$/.test(d.reply.pubkey)
          ? d.reply
          : null,
      attachments: Array.isArray(d.attachments)
        ? d.attachments.filter(
            (a) => typeof a.url === "string" && /^[a-f0-9]{64}$/.test(a.sha256),
          )
        : [],
    };
  } catch {
    return emptyDraft();
  }
}
export function buildNote(draft, pubkey) {
  const text = draft.text.trim();
  if (!text) throw new Error("Scrivi qualcosa prima di pubblicare.");
  const tags = draft.sensitive ? [["content-warning", "NSFW o contenuto sensibile"]] : [];
  if (draft.reply) {
    const note = draft.reply,
      root = note.tags?.find((t) => t[0] === "e" && t[3] === "root");
    if (root) {
      tags.push(
        ["e", root[1], root[2] || "", "root"],
        ["e", note.id, "", "reply"],
      );
    } else tags.push(["e", note.id, "", "root"]);
    const people = new Set([
      note.pubkey,
      ...(note.tags || []).filter((t) => t[0] === "p").map((t) => t[1]),
    ]);
    for (const p of people) if (p !== pubkey) tags.push(["p", p]);
  }
  for (const tag of new Set(
    [...text.matchAll(/(?:^|\s)#([\p{L}\p{N}_]+)/gu)].map((m) =>
      m[1].toLowerCase(),
    ),
  ))
    tags.push(["t", tag]);
  for (const match of text.matchAll(
    /nostr:((?:nevent|note|npub|nprofile)1[023456789acdefghjklmnpqrstuvwxyz]+)/g,
  ))
    try {
      const d = nip19.decode(match[1]);
      if (d.type === "nevent")
        tags.push([
          "q",
          d.data.id,
          d.data.relays?.[0] || "",
          d.data.author || "",
        ]);
      if (d.type === "note") tags.push(["q", d.data]);
      if (d.type === "npub") tags.push(["p", d.data]);
      if (d.type === "nprofile") tags.push(["p", d.data.pubkey]);
    } catch {}
  for (const media of draft.attachments)
    if (text.includes(media.url))
      tags.push([
        "imeta",
        "url " + media.url,
        "m " + media.type,
        "x " + media.sha256,
        "size " + media.size,
      ]);
  return {
    kind: 1,
    pubkey,
    created_at: Math.floor(Date.now() / 1000),
    tags: tags.filter(
      (t, i, all) =>
        all.findIndex((v) => JSON.stringify(v) === JSON.stringify(t)) === i,
    ),
    content: text,
  };
}
