import { avatarUrl } from "../services/profiles.js";
let initialized = false;
// Native image decoding supports hosts without CORS. URLs are validated before
// assigning src, referrers are omitted, and only nearby images enter the queue.
// The browser handles transfer/decode limits; native images can follow redirects.
export function initAvatarLoading() {
  if (initialized) return;
  initialized = true;
  const active = new Map(), queue = new Set(), seen = new WeakSet();
  let running = 0;
  function pump() {
    while (running < 4 && queue.size) {
      const img = queue.values().next().value;
      queue.delete(img);
      const url = avatarUrl(img.dataset.avatarSrc);
      if (!url || !img.isConnected) continue;
      running++;
      let finished = false;
      const finish = (failed = false) => {
        if (finished) return;
        finished = true; clearTimeout(timer); running--; active.delete(img);
        if (failed && img.isConnected) { img.hidden = true; img.dataset.imageFailed = "true"; }
        pump();
      };
      const timer = setTimeout(() => { img.removeAttribute("src"); finish(true); }, 15000);
      active.set(img, () => { img.removeAttribute("src"); finish(); });
      img.addEventListener("load", () => { img.dataset.loaded = "true"; finish(); }, { once: true });
      img.addEventListener("error", () => finish(true), { once: true });
      img.referrerPolicy = "no-referrer"; img.src = url;
    }
  }
  const visible = globalThis.IntersectionObserver ? new IntersectionObserver((entries) => {
    for (const entry of entries) if (entry.isIntersecting && queue.size < 512) {
      visible.unobserve(entry.target); queue.add(entry.target);
    }
    pump();
  }, { rootMargin: "200px" }) : null;
  function scan(root) {
    if (root.nodeType !== 1) return;
    for (const img of [...(root.matches("img[data-avatar-src]") ? [root] : []), ...root.querySelectorAll("img[data-avatar-src]")]) {
      if (seen.has(img)) continue;
      seen.add(img);
      if (visible) visible.observe(img); else queue.add(img);
    }
    pump();
  }
  new MutationObserver((records) => {
    for (const [img, cancel] of active) if (!img.isConnected) cancel();
    for (const img of queue) if (!img.isConnected) queue.delete(img);
    for (const record of records) {
      for (const node of record.removedNodes) if (node.nodeType === 1)
        for (const img of [node, ...node.querySelectorAll("img[data-avatar-src]")]) if (!img.isConnected) visible?.unobserve(img);
      for (const node of record.addedNodes) scan(node);
    }
  }).observe(document.body, { childList: true, subtree: true });
  scan(document.body);
}
