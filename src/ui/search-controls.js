import { SEARCH_HELP } from "../services/advanced-search.js";
import { escapeHtml as esc } from "../lib/content.js";
export function mountSearchControls(container) {
  const section = document.createElement("details"); section.className = "advanced-search panel";
  section.innerHTML = `<summary>Ricerca avanzata</summary><div class="advanced-fields">${[["from","Da questi utenti"],["to","Risposte a"],["mentions","Menzioni di"],["since","Dal giorno"],["until","Prima del giorno"],["lang","Lingua del contenuto"],["min_faves","Minimo mi piace"],["min_retweets","Minimo repost"],["min_replies","Minimo risposte"],["url","Link contenente"],["source","Client di origine"],["near","Località dichiarata"]].map(([key,label]) => `<label>${label}<input data-search-op="${key}" type="${["since","until"].includes(key)?"date":key.startsWith("min_")?"number":"text"}"></label>`).join("")}<label>Tipo di contenuto<select data-search-op="filter"><option value="">Tutti</option>${["images","videos","media","links","replies","quotes","verified","safe","nsfw","polls","articles"].map((v) => `<option value="${v}">${v}</option>`).join("")}</select></label></div><button type="button" id="apply-search-filters">Applica filtri</button><details><summary>Guida ai comandi</summary><p data-no-i18n class="search-syntax">${esc(SEARCH_HELP)}</p><p>AND, OR, NOT, parentesi e il prefisso meno combinano o escludono risultati. I conteggi usano le interazioni ricevute. Lingua, posizione e client richiedono metadati disponibili: nessuna posizione viene dedotta o inviata a un geocoder.</p></details>`;
  container.querySelector("#search-form").after(section);
  section.querySelector("#apply-search-filters").onclick = () => {
    const input = container.querySelector("#search-input");
    const extra = [...section.querySelectorAll("[data-search-op]")].filter((el) => el.value.trim()).map((el) => `${el.dataset.searchOp}:${/\s/.test(el.value)?JSON.stringify(el.value):el.value}`).join(" ");
    input.value = (input.value + " " + extra).trim(); container.querySelector("#search-form").requestSubmit();
  };
}
