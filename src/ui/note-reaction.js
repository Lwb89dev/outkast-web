import { icon } from "./icons.js";
import { escapeHtml, renderCustomEmoji } from "../lib/content.js";
import { emojiOfReaction } from "../services/custom-emoji.js";
import { privacyEnabled } from "../services/privacy.js";

export function updateNoteReaction(button, reaction) {
  const visual = button.querySelector(".reaction-icon");
  if (!visual) return;
  const revision = `${reaction?.id || ""}:${privacyEnabled("media")}`;
  if (visual.dataset.revision === revision) return;
  visual.dataset.revision = revision;
  const emoji = emojiOfReaction(reaction);
  visual.innerHTML = emoji && privacyEnabled("media")
    ? renderCustomEmoji(emoji)
    : reaction?.content && !["+", "-"].includes(reaction.content)
      ? `<span class="reaction-symbol" data-user-content>${escapeHtml(reaction.content.slice(0, 64))}</span>`
      : icon("like", 18);
}
