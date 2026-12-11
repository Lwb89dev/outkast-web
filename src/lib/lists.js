// Merge public entries while preserving unknown tags and encrypted list content.
export function mergePublicList(existing, type, ids) {
  const tags = (existing?.tags || []).map((t) => [...t]);
  for (const id of ids)
    if (!tags.some((t) => t[0] === type && t[1] === id)) tags.push([type, id]);
  return { tags, content: existing?.content || "" };
}
