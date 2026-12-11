import { getEventHash } from "nostr-tools/pure";
function leadingBits(id) {
  let bits = 0;
  for (const c of id) {
    const n = parseInt(c, 16);
    if (n === 0) bits += 4;
    else {
      bits += Math.clz32(n) - 28;
      break;
    }
  }
  return bits;
}
self.onmessage = ({ data }) => {
  const { template, difficulty } = data;
  const event = {
    ...template,
    tags: template.tags.filter((t) => t[0] !== "nonce").map((t) => [...t]),
  };
  const tag = ["nonce", "0", String(difficulty)];
  event.tags.push(tag);
  const started = Date.now();
  for (let nonce = 0; ; nonce++) {
    tag[1] = String(nonce);
    const id = getEventHash(event);
    if (leadingBits(id) >= difficulty) {
      self.postMessage({ event, id });
      return;
    }
    if (nonce % 4096 === 0) {
      self.postMessage({ progress: nonce });
      if (Date.now() - started > 20000) {
        self.postMessage({
          error: "Mining troppo lungo: riduci la difficoltà o riprova.",
        });
        return;
      }
    }
  }
};
