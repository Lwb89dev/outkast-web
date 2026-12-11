import { pollDefinition, pollResults, voteTemplate } from "../services/social-content.js";
import { escapeHtml as esc } from "../lib/content.js";
export function pollCard(poll) {
  const definition = pollDefinition(poll);
  return `<section class="feed-poll" data-poll-id="${poll.id}"><h3 data-user-content>${esc(poll.content)}</h3><form data-feed-vote="${poll.id}"><fieldset><legend>Scegli ${definition.type === "singlechoice" ? "una risposta" : "una o più risposte"}</legend>${definition.options.map((o) => `<label><input type="${definition.type === "singlechoice" ? "radio" : "checkbox"}" name="choice" value="${esc(o.id)}"><span data-user-content>${esc(o.label)}</span></label>`).join("")}</fieldset><button type="submit" ${definition.ends <= Date.now()/1000 ? "disabled" : ""}>${definition.ends <= Date.now()/1000 ? "Sondaggio concluso" : "Vota"}</button></form><div class="feed-poll-results" aria-live="polite"></div><button type="button" data-open-feed-poll="${poll.id}">Apri sondaggio</button></section>`;
}
export function createFeedPolls({ pool, store, getRelays, getIdentity, publish, open, onError }) {
  let sub = null, key = "";
  function refresh(root) {
    const cards = [...root.querySelectorAll("[data-poll-id]")];
    const ids = cards.map((node) => node.dataset.pollId);
    const next = ids.join(",") + getRelays().join(",");
    if (next !== key) {
      key = next; sub?.close(); sub = null;
      if (ids.length) sub = pool.subscribeMany(getRelays(), { kinds:[1018], "#e":ids, limit:1000 }, { onevent: (event) => store.put(event) });
    }
    const events = store.values();
    for (const card of cards) {
      const poll = store.get(card.dataset.pollId); if (!poll) continue;
      const result = pollResults(poll,events), definition = pollDefinition(poll);
      const html = definition.options.map((o) => `<div class="poll-result"><span data-user-content>${esc(o.label)}</span><strong>${result.counts[o.id] || 0}</strong></div>`).join("") + `<small>${result.voters} votanti osservati</small>`;
      const node = card.querySelector(".feed-poll-results");
      if (node.dataset.source !== html) { node.dataset.source = html; node.innerHTML = html; }
      card.querySelector("[data-open-feed-poll]").onclick = () => open(poll.id);
      card.querySelector("form").onsubmit = async (e) => {
        e.preventDefault(); if (!getIdentity()) return onError("Connetti la tua identità per votare.");
        const button = e.submitter || e.target.querySelector("button"); button.disabled = true;
        try { const choices = [...new FormData(e.target).getAll("choice")]; await publish(voteTemplate(poll, choices, getIdentity())); }
        catch(error) { onError(error.message); }
        finally { if (button.isConnected) button.disabled = false; }
      };
    }
  }
  return { refresh, close() { sub?.close(); sub = null; key = ""; } };
}
