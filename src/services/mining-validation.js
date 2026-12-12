import { getEventHash } from "nostr-tools/pure";
export function leadingBits(id) {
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
export function validateMined(template, candidate, id, difficulty) {
  if (
    !candidate ||
    !Array.isArray(candidate.tags) ||
    candidate.tags.filter((t) => t[0] === "nonce").length !== 1
  )
    return false;
  for (const key of ["kind", "pubkey", "created_at", "content"])
    if (candidate[key] !== template[key]) return false;
  if (
    JSON.stringify(candidate.tags.filter((t) => t[0] !== "nonce")) !==
    JSON.stringify(template.tags.filter((t) => t[0] !== "nonce"))
  )
    return false;
  const nonce = candidate.tags.find((t) => t[0] === "nonce");
  return (
    /^\d+$/.test(nonce[1]) &&
    Number(nonce[2]) === difficulty &&
    getEventHash(candidate) === id &&
    leadingBits(id) >= difficulty
  );
}
