// Image lightbox: native <dialog> (focus trap, Esc, inert page) + ←/→ navigation.
// Images are already-validated public URLs taken from the feed's own <img> elements.
import { icon } from "./icons.js";
import { translate } from "../i18n/index.js";
import { publicNetworkUrl } from "../lib/safe-url.js";

let trigger = null;
export function initLightbox() {
  document.addEventListener("click", (event) => {
    // A profile picture: one image, named after the person.
    const picture = event.target.closest("[data-open-picture]");
    if (picture && event.button <= 0) {
      const image = picture.querySelector("img[data-avatar-src]");
      const src = publicNetworkUrl(image?.dataset.avatarSrc);
      if (!src) return;
      event.preventDefault();
      trigger = picture;
      open([{ src, alt: image.alt || "" }], 0, "Foto profilo");
      return;
    }
    const frame = event.target.closest(".media-frame[data-lightbox]");
    if (!frame || event.button > 0) return;
    event.preventDefault();
    const gallery = frame.closest(".note-gallery");
    const frames = gallery ? [...gallery.querySelectorAll(".media-frame[data-lightbox]")] : [frame];
    trigger = frame;
    open(
      frames
        .map((f) => ({ src: publicNetworkUrl(f.querySelector("img")?.dataset.avatarSrc), alt: f.querySelector("img")?.alt || "" }))
        .filter((item) => item.src),
      Math.max(0, frames.indexOf(frame)),
    );
  });
}

function open(items, start, label = "Immagini della nota") {
  if (!items.length) return;
  let index = start;
  const dialog = document.createElement("dialog");
  dialog.className = "lightbox";
  dialog.setAttribute("aria-label", translate(label));
  const figure = document.createElement("figure");
  const image = document.createElement("img");
  image.referrerPolicy = "no-referrer";
  image.decoding = "async";
  const caption = document.createElement("figcaption");
  figure.append(image, caption);
  const control = (name, label, action) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "icon-button lightbox-" + name;
    button.setAttribute("aria-label", translate(label));
    button.innerHTML = icon(name === "close" ? "close" : name === "prev" ? "back" : "chevronRight", 26);
    button.addEventListener("click", action);
    return button;
  };
  const show = (next) => {
    index = (next + items.length) % items.length;
    const item = items[index];
    image.src = item.src;
    image.alt = item.alt;
    caption.textContent = (items.length > 1 ? `${index + 1} / ${items.length}` : "") + (item.alt && item.alt !== "Immagine della nota" ? (items.length > 1 ? " · " : "") + item.alt : "");
    prev.hidden = next_.hidden = items.length < 2;
    // Warm the neighbours so stepping through feels instant.
    for (const offset of [1, -1]) {
      const warm = new Image();
      warm.referrerPolicy = "no-referrer";
      warm.src = items[(index + offset + items.length) % items.length].src;
    }
  };
  const closer = control("close", "Chiudi", () => dialog.close());
  const prev = control("prev", "Immagine precedente", () => show(index - 1));
  const next_ = control("next", "Immagine successiva", () => show(index + 1));
  dialog.append(figure, closer, prev, next_);
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight") show(index + 1);
    else if (event.key === "ArrowLeft") show(index - 1);
    else return;
    event.preventDefault();
  });
  // A click on the backdrop (not on the picture or a control) dismisses.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target === figure) dialog.close();
  });
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  });
  document.body.append(dialog);
  show(index);
  dialog.showModal();
  closer.focus();
}
