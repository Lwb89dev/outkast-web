// Keep unchanged cards mounted when relay events arrive: open menus, loaded
// media, focus and the browser's scroll anchor must survive a feed refresh.
const rendered = new WeakMap();
export function updateFeed(feed, markup) {
  if (Array.isArray(markup)) return updateRows(feed, markup);
  const template = feed.ownerDocument.createElement("template");
  template.innerHTML = markup;
  const existing = new Map(
    [...feed.querySelectorAll(":scope > [data-note-id]")].map((node) => [
      node.dataset.noteId,
      node,
    ]),
  );
  const desired = [...template.content.children].map((node) => {
    const previous = existing.get(node.dataset.noteId);
    const source = node.outerHTML;
    if (previous && rendered.get(previous) === source) return previous;
    rendered.set(node, source);
    return node;
  });
  desired.forEach((node, index) => {
    if (feed.children[index] !== node)
      feed.insertBefore(node, feed.children[index] || null);
  });
  const keep = new Set(desired);
  [...feed.children].forEach((node) => {
    if (!keep.has(node)) node.remove();
  });
}

// A row's revision describes its inputs, not its live DOM. Parse only new or
// changed rows; loaded media, translated labels and focus remain mounted.
function updateRows(feed, rows) {
  const existing = new Map(
    [...feed.children].map((n) => [n.dataset.noteId, n]),
  );
  const desired = rows.map(({ id, revision, render, node: supplied }) => {
    if (supplied) return supplied;
    const previous = existing.get(id);
    if (previous && rendered.get(previous) === revision) return previous;
    const template = feed.ownerDocument.createElement("template");
    template.innerHTML = render();
    const node = template.content.firstElementChild;
    rendered.set(node, revision);
    return node;
  });
  desired.forEach((node, i) => {
    if (feed.children[i] !== node)
      feed.insertBefore(node, feed.children[i] || null);
  });
  const keep = new Set(desired);
  for (const node of [...feed.children]) if (!keep.has(node)) node.remove();
}
