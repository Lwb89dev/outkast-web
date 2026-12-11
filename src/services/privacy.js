let revision = 0;
const allowedAvatars = new Set();
export function privacyEnabled(name) {
  try {
    // Pictures load by default; the person can switch either kind off.
    if (name === "avatars" || name === "media") return globalThis.localStorage?.getItem("outkast-privacy:" + name) !== "false";
    return (
      globalThis.localStorage?.getItem("outkast-privacy:" + name) === "true"
    );
  } catch {
    return false;
  }
}
export function setPrivacy(name, enabled) {
  if (!["avatars", "media", "zap-verification"].includes(name)) return;
  try {
    globalThis.localStorage?.setItem(
      "outkast-privacy:" + name,
      String(!!enabled),
    );
  } catch {}
  revision++;
  globalThis.dispatchEvent?.(new CustomEvent("outkast-privacy"));
}
export function allowAvatar(key) {
  if (allowedAvatars.size >= 1000)
    allowedAvatars.delete(allowedAvatars.values().next().value);
  allowedAvatars.add(key);
  revision++;
  globalThis.dispatchEvent?.(new CustomEvent("outkast-privacy"));
}
export const avatarAllowed = (key) =>
  privacyEnabled("avatars") || allowedAvatars.has(key);
export const privacyRevision = () => revision;
