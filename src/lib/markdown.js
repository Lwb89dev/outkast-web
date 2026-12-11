import MarkdownIt from "markdown-it";
import createDOMPurify from "dompurify";
import { safeWebUrl } from "./safe-url.js";
import { escapeHtml, nostrHref, renderMedia } from "./content.js";
import { privacyEnabled } from "../services/privacy.js";
const md = new MarkdownIt({
  html: false,
  linkify: false,
  typographer: false,
  breaks: false,
});
md.validateLink = (value) => !!(safeWebUrl(value) || nostrHref(value));
md.renderer.rules.link_open = (tokens, index) => {
  const href = tokens[index].attrGet("href");
  const safe = safeWebUrl(href) || nostrHref(href);
  return safe
    ? `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">`
    : "<span>";
};
// Remote media stays a link until explicitly opened. No iframe, HTML or inline script.
md.renderer.rules.image = (tokens, index) => {
  const token = tokens[index],
    url = safeWebUrl(token.attrGet("src"));
  if (!url) return escapeHtml(token.content);
  // With "Carica le immagini delle note" off, an image is just a link.
  return (
    (privacyEnabled("media") && renderMedia(url, "image/png", token.content || "Immagine")) ||
    `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${escapeHtml(token.content || "Immagine")}</a>`
  );
};
export function renderMarkdown(text, domWindow = globalThis.window) {
  const clean = createDOMPurify(domWindow);
  return clean.sanitize(md.render(String(text)), {
    ALLOWED_TAGS: [
      "img",
      "p",
      "br",
      "strong",
      "em",
      "s",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "blockquote",
      "ul",
      "ol",
      "li",
      "pre",
      "code",
      "hr",
      "a",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
    ],
    ALLOWED_ATTR: ["href", "title", "target", "rel", "referrerpolicy", "class", "alt", "loading", "decoding", "data-avatar-src"],
    ALLOW_DATA_ATTR: false,
  });
}
