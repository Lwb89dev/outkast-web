import { verifyNostrEvent } from "../lib/event-verification.js";
import { unlockList } from "./private-lists.js";
// Set one entry without publishing any unrelated private entries. The caller
// renders/persists local bookmarks; decrypted tags remain inside this service.
export function createBookmarkManager({ pool, getRelays, getIdentity, getSigner,
  getSession = getIdentity, publish, onLocalChange = () => {},
}) {
  let queue = Promise.resolve();
  return {
    set(id, { saved = true, visibility = "local" } = {}) {
      if (!/^[a-f0-9]{64}$/.test(id) || !["local","private","public"].includes(visibility)) return Promise.reject(new Error("Segnalibro non valido."));
      const owner = getIdentity(), session = getSession();
      const current = () => owner === getIdentity() && session === getSession();
      const work = async () => {
        if (!current()) throw new Error("Sessione cambiata.");
        if (visibility === "local") { onLocalChange(id,saved,visibility); return { visibility, saved }; }
        if (!owner) throw new Error("Connetti la tua identità.");
        const signer = getSigner();
        const events = await pool.querySync(getRelays(), { kinds:[10003], authors:[owner], limit:20 });
        if (!current()) throw new Error("Sessione cambiata.");
        const existing = events.filter((e) => e.kind === 10003 && e.pubkey === owner && verifyNostrEvent(e)).sort((a,b) => b.created_at-a.created_at || a.id.localeCompare(b.id))[0];
        let tags = (existing?.tags || []).map((t) => [...t]), content = existing?.content || "";
        const previouslyPublic = tags.some((t) => t[0] === "e" && t[1] === id);
        if (visibility === "public") {
          tags = tags.filter((t) => !(t[0] === "e" && t[1] === id));
          if (saved) tags.push(["e",id]);
        } else {
          if (!signer?.nip44?.encrypt) throw new Error("Il signer deve supportare NIP-44 per i segnalibri privati.");
          const hidden = await unlockList(existing, owner, signer);
          if (!current()) throw new Error("Sessione cambiata.");
          const next = hidden.filter((t) => !(t[0] === "e" && t[1] === id));
          if (saved) next.push(["e",id]);
          content = next.length ? await signer.nip44.encrypt(owner,JSON.stringify(next)) : "";
          // Explicitly selecting private moves the current public list entry.
          // Historic public events cannot be made secret retroactively.
          tags = tags.filter((t) => !(t[0] === "e" && t[1] === id));
        }
        if (!current()) throw new Error("Sessione cambiata.");
        const template = { kind:10003, pubkey:owner, created_at:Math.max(Math.floor(Date.now()/1000),(existing?.created_at || 0)+1), tags, content };
        const event = await publish(template);
        if (!current()) throw new Error("Sessione cambiata.");
        onLocalChange(id,saved,visibility);
        return { visibility, saved, previouslyPublic, event };
      };
      const job = queue.then(work);
      queue = job.catch(() => {}); return job;
    },
  };
}
