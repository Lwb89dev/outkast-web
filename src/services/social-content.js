import { publicNetworkUrl } from "../lib/safe-url.js";
import * as nip19 from "nostr-tools/nip19";
import { verifyNostrEvent as verifyEvent } from "../lib/event-verification.js";
import { secureRelay } from "./relay-directory.js";
export const tag = (event, key) =>
  event?.tags.find((t) => t[0] === key)?.[1] || "";
export function coordinate(event) {
  return `${event.kind}:${event.pubkey}:${tag(event, "d")}`;
}
export function pointer(event) {
  return nip19.naddrEncode({
    kind: event.kind,
    pubkey: event.pubkey,
    identifier: tag(event, "d"),
  });
}
export function decodePointer(value, kind) {
  const d = nip19.decode(value.replace(/^nostr:/, ""));
  if (d.type !== "naddr" || d.data.kind !== kind)
    throw new Error("Indirizzo Nostr non valido.");
  return d.data;
}
export function newer(a, b) {
  return (
    !b ||
    a.created_at > b.created_at ||
    (a.created_at === b.created_at && a.id < b.id)
  );
}
export function latestAddressable(events) {
  const map = new Map();
  for (const e of events) {
    const key = coordinate(e);
    if (newer(e, map.get(key))) map.set(key, e);
  }
  return [...map.values()];
}
function text(value, name, max) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new Error(`${name}: valore richiesto (massimo ${max} caratteri).`);
  return value.trim();
}
export function articleTemplate(fields, identity, existing) {
  if (existing && existing.pubkey !== identity)
    throw new Error("Puoi modificare solo i tuoi articoli.");
  const d = existing
    ? tag(existing, "d")
    : text(fields.identifier, "Identificatore", 200);
  const managed = new Set(["d", "title", "summary", "image", "t", "published_at"]);
  const tags = (existing?.tags || []).filter((t) => !managed.has(t[0]));
  tags.push(
    ["d", d],
    ["title", text(fields.title, "Titolo", 200)],
    ["summary", String(fields.summary || "").slice(0, 2000)],
    [
      "published_at",
      tag(existing, "published_at") || String(Math.floor(Date.now() / 1000)),
    ],
  );
  // The cover is optional, but a value that is not a public https picture is an error, not silently dropped.
  const cover = String(fields.image || "").trim();
  if (cover) {
    const safe = publicNetworkUrl(cover);
    if (!safe || !safe.startsWith("https://")) throw new Error("Copertina: usa l’indirizzo https di un’immagine pubblica.");
    tags.push(["image", safe]);
  }
  for (const t of new Set(
    String(fields.topics || "")
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((t) => t.replace(/^#/, "").toLowerCase()),
  ))
    tags.push(["t", t]);
  return {
    kind: 30023,
    pubkey: identity,
    created_at: Math.max(
      Math.floor(Date.now() / 1000),
      (existing?.created_at || 0) + 1,
    ),
    tags,
    content: text(fields.content, "Articolo", 100000),
  };
}
export function pollDefinition(event) {
  const options = event.tags.filter((t) => t[0] === "option");
  const type = tag(event, "polltype") || "singlechoice";
  const endRaw = tag(event, "endsAt");
  const ends = endRaw ? Number(endRaw) : Infinity;
  if (
    event.kind !== 1068 ||
    options.length < 2 ||
    options.length > 20 ||
    options.some((t) => !/^[a-z0-9]+$/i.test(t[1]) || !t[2]) ||
    new Set(options.map((t) => t[1])).size !== options.length ||
    !["singlechoice", "multiplechoice"].includes(type) ||
    (!Number.isSafeInteger(ends) && ends !== Infinity) ||
    ends <= event.created_at
  )
    throw new Error("Sondaggio non valido o non supportato.");
  return {
    options: options.map((t) => ({ id: t[1], label: t[2] })),
    type,
    ends,
    relays: [
      ...new Set(
        event.tags
          .filter((t) => t[0] === "relay")
          .map((t) => secureRelay(t[1]))
          .filter(Boolean),
      ),
    ].slice(0, 4),
  };
}
export function pollTemplate(fields, identity, relays) {
  const labels = String(fields.options || "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  if (
    labels.length < 2 ||
    labels.length > 20 ||
    new Set(labels).size !== labels.length ||
    labels.some((s) => s.length > 200)
  )
    throw new Error(
      "Inserisci da due a venti opzioni distinte (massimo 200 caratteri).",
    );
  const now = Math.floor(Date.now() / 1000),
    ends = Math.floor(new Date(fields.ends).getTime() / 1000);
  if (!Number.isSafeInteger(ends) || ends <= now)
    throw new Error("Scegli una scadenza futura.");
  const urls = [...new Set(relays.map(secureRelay).filter(Boolean))].slice(
    0,
    4,
  );
  if (!urls.length) throw new Error("Configura almeno un relay.");
  return {
    kind: 1068,
    pubkey: identity,
    created_at: now,
    tags: [
      ...labels.map((label, i) => ["option", String(i + 1), label]),
      ...urls.map((r) => ["relay", r]),
      [
        "polltype",
        fields.type === "multiplechoice" ? "multiplechoice" : "singlechoice",
      ],
      ["endsAt", String(ends)],
    ],
    content: text(fields.question, "Domanda", 2000),
  };
}
export function voteTemplate(poll, choices, identity) {
  const d = pollDefinition(poll);
  if (d.ends <= Date.now() / 1000) throw new Error("Il sondaggio è terminato.");
  const valid = new Set(d.options.map((o) => o.id));
  const selected = [...new Set(choices)];
  if (
    !selected.length ||
    selected.some((c) => !valid.has(c)) ||
    (d.type === "singlechoice" && selected.length !== 1)
  )
    throw new Error("Seleziona le opzioni consentite.");
  return {
    kind: 1018,
    pubkey: identity,
    created_at: Math.floor(Date.now() / 1000),
    tags: [["e", poll.id], ...selected.map((c) => ["response", c])],
    content: "",
  };
}
export function pollResults(poll, events, now = Math.floor(Date.now() / 1000)) {
  const d = pollDefinition(poll),
    latest = new Map(),
    counts = Object.fromEntries(d.options.map((o) => [o.id, 0]));
  for (const e of events) {
    const refs = e.tags.filter((t) => t[0] === "e");
    if (
      e.kind !== 1018 ||
      refs.length !== 1 ||
      refs[0][1] !== poll.id ||
      e.created_at < poll.created_at ||
      e.created_at > d.ends ||
      e.created_at > now
    )
      continue;
    if (newer(e, latest.get(e.pubkey))) latest.set(e.pubkey, e);
  }
  let voters = 0;
  for (const e of latest.values()) {
    let choices = e.tags.filter((t) => t[0] === "response").map((t) => t[1]);
    if (d.type === "singlechoice") choices = choices.slice(0, 1);
    choices = [...new Set(choices)].filter((c) => Object.hasOwn(counts, c));
    if (choices.length) voters++;
    for (const c of choices) counts[c]++;
  }
  return { counts, voters, latest };
}
export function communityTemplate(fields, identity, existing) {
  if (existing && existing.pubkey !== identity)
    throw new Error("Solo il creatore può modificare questa community.");
  const identifier = existing
    ? tag(existing, "d")
    : text(fields.identifier, "Identificatore", 200);
  const moderators = String(fields.moderators || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((value) => {
      if (/^[a-f0-9]{64}$/.test(value)) return value;
      const d = nip19.decode(value);
      if (d.type !== "npub")
        throw new Error("Moderatore: usa npub o chiave pubblica hex.");
      return d.data;
    });
  const relays = String(fields.relays || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((r) => {
      const url = secureRelay(r);
      if (!url) throw new Error("Inserisci relay wss:// validi.");
      return url;
    });
  if (!relays.length || relays.length > 4)
    throw new Error("Configura da uno a quattro relay della community.");
  const tags = (existing?.tags || []).filter(
    (t) =>
      !["d", "name", "description", "relay", ...(fields.image !== undefined ? ["image","banner"] : [])].includes(t[0]) &&
      !(t[0] === "p" && t[3] === "moderator"),
  );
  tags.push(
    ["d", identifier],
    ["name", text(fields.name, "Nome", 200)],
    ["description", String(fields.description || "").slice(0, 10000)],
    ...[...new Set(moderators)].map((p) => ["p", p, "", "moderator"]),
    ...[...new Set(relays)].map((r) => ["relay", r]),
  );
  if (fields.image?.trim()) {
    const image = publicNetworkUrl(fields.image.trim());
    if (!image) throw new Error("Usa una copertina HTTPS pubblica valida.");
    tags.push(["image", image]);
  }
  return {
    kind: 34550,
    pubkey: identity,
    created_at: Math.max(
      Math.floor(Date.now() / 1000),
      (existing?.created_at || 0) + 1,
    ),
    tags,
    content: "",
  };
}
export function communityRelays(community, fallback) {
  const urls = community.tags
    .filter((t) => t[0] === "relay")
    .map((t) => secureRelay(t[1]))
    .filter(Boolean);
  return urls.length ? [...new Set(urls)].slice(0, 4) : fallback;
}
export function moderators(community) {
  return new Set([
    community.pubkey,
    ...community.tags
      .filter((t) => t[0] === "p" && t[3] === "moderator")
      .map((t) => t[1]),
  ]);
}
export function communityPost(community, content, identity, parent) {
  const addr = coordinate(community),
    tags = [
      ["A", addr],
      ["P", community.pubkey],
      ["K", "34550"],
    ];
  if (parent) {
    if (!belongsToCommunity(parent, addr))
      throw new Error("La risposta non appartiene alla community.");
    tags.push(
      ["e", parent.id],
      ["p", parent.pubkey],
      ["k", String(parent.kind)],
    );
  } else tags.push(["a", addr], ["p", community.pubkey], ["k", "34550"]);
  return {
    kind: 1111,
    pubkey: identity,
    created_at: Math.floor(Date.now() / 1000),
    tags,
    content: text(content, "Messaggio", 20000),
  };
}
export function belongsToCommunity(post, addr) {
  return post.kind === 1111
    ? post.tags.some((t) => t[0] === "A" && t[1] === addr)
    : post.kind === 1 && post.tags.some((t) => t[0] === "a" && t[1] === addr);
}
export function approvalTemplate(community, post, identity) {
  if (!moderators(community).has(identity))
    throw new Error("Non sei un moderatore.");
  if (!belongsToCommunity(post, coordinate(community)))
    throw new Error("Post estraneo alla community.");
  return {
    kind: 4550,
    pubkey: identity,
    created_at: Math.floor(Date.now() / 1000),
    tags: [
      ["a", coordinate(community)],
      ["e", post.id],
      ["p", post.pubkey],
      ["k", String(post.kind)],
    ],
    content: JSON.stringify(post),
  };
}
export function approvedPost(community, approval, knownPost) {
  if (
    approval.kind !== 4550 ||
    !verifyEvent(approval) ||
    !moderators(community).has(approval.pubkey) ||
    !approval.tags.some((t) => t[0] === "a" && t[1] === coordinate(community))
  )
    return null;
  try {
    const post = approval.content ? JSON.parse(approval.content) : knownPost;
    if (
      !verifyEvent(post) ||
      !belongsToCommunity(post, coordinate(community)) ||
      !approval.tags.some((t) => t[0] === "e" && t[1] === post.id) ||
      !approval.tags.some((t) => t[0] === "p" && t[1] === post.pubkey) ||
      !approval.tags.some((t) => t[0] === "k" && t[1] === String(post.kind))
    )
      return null;
    return post;
  } catch {
    return null;
  }
}
