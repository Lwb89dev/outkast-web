import { avatarUrl } from "../services/profiles.js";
let initialized = false;
// Native image decoding supports hosts without CORS. URLs are validated before
// assigning src, referrers are omitted, and only nearby images enter the queue.
// The browser handles transfer/decode limits; native images can follow redirects.
// Videos (data-preview) start with preload="none" and only fetch their first frame once they are near the screen.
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
  // 600px ahead is enough for the first frame to be there by the time the video scrolls into view.
  const previews = globalThis.IntersectionObserver ? new IntersectionObserver((entries) => {
    for (const entry of entries) if (entry.isIntersecting) startPreview(entry.target);
  }, { rootMargin: "600px" }) : null;
  function startPreview(video) {
    previews?.unobserve(video);
    video.removeAttribute("data-preview");
    video.preload = "metadata";
  }
  function scan(root) {
    if (root.nodeType !== 1) return;
    for (const img of [...(root.matches("img[data-avatar-src]") ? [root] : []), ...root.querySelectorAll("img[data-avatar-src]")]) {
      if (seen.has(img)) {
        // A node that comes back after being detached mid-load (a page kept alive between visits) starts over:
        // the cancel above removed its src, and nothing else would ever look at it again.
        if (img.dataset.loaded !== "true" && img.dataset.imageFailed !== "true" && !img.getAttribute("src") && !queue.has(img) && !active.has(img))
          if (visible) visible.observe(img); else queue.add(img);
        continue;
      }
      seen.add(img);
      if (visible) visible.observe(img); else queue.add(img);
    }
    for (const video of [...(root.matches("video[data-preview]") ? [root] : []), ...root.querySelectorAll("video[data-preview]")])
      if (previews) previews.observe(video); else startPreview(video);
    pump();
  }
  new MutationObserver((records) => {
    for (const [img, cancel] of active) if (!img.isConnected) cancel();
    for (const img of queue) if (!img.isConnected) queue.delete(img);
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (node.nodeType !== 1) continue;
        for (const img of [node, ...node.querySelectorAll("img[data-avatar-src]")]) if (!img.isConnected) visible?.unobserve(img);
        for (const video of [node, ...node.querySelectorAll("video[data-preview]")]) if (!video.isConnected) previews?.unobserve(video);
      }
      for (const node of record.addedNodes) scan(node);
    }
  }).observe(document.body, { childList: true, subtree: true });
  scan(document.body);
}
