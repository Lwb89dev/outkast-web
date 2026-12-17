import { timeMarkup } from "../ui/time.js";
import { updateFeed } from "../ui/feed.js";
import { identityLabel } from "../ui/identity.js";
import { getPreferences, hiddenByPreferences, preferencesRevision } from "../services/preferences.js";
import { publicNetworkUrl } from "../lib/safe-url.js";
import { sensitiveContent } from "../lib/sensitive.js";
import { avatar } from "../ui/profile-card.js";
import { profileName } from "../services/profiles.js";
import { getLocale } from "../i18n/index.js";
import { createPager } from "../services/pager.js";
import { escapeHtml as esc, renderText } from "../lib/content.js";
import { renderMarkdown } from "../lib/markdown.js";
import {
  tag,
  coordinate,
  pointer,
  decodePointer,
  latestAddressable,
  newer,
  articleTemplate,
  pollTemplate,
  pollDefinition,
  pollResults,
  voteTemplate,
  communityTemplate,
  communityRelays,
  communityPost,
  moderators,
  approvalTemplate,
  approvedPost,
  belongsToCommunity,
} from "../services/social-content.js";

const field = (name, label, value = "", type = "text", required = true) =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${required ? "required" : ""}></label>`;
const area = (name, label, value = "") =>
  `<label>${label}<textarea name="${name}" rows="5">${esc(value)}</textarea></label>`;
export function createSocialPages({
  container,
  store,
  isSaved = () => false,
  toggleSaved = () => {},
  getAuthorRelays = async () => getRelays(),
  pool,
  getRelays,
  getIdentity,
  getProfile = () => null,
  getFollows = () => null,
  getTrust = () => null,
  requestProfile = () => {},
  isBlocked = () => false,
  sendTemplate,
  message,
  navigate,
  storage = localStorage,
}) {
  const name = (e) => {
    requestProfile(e.pubkey);
    return profileName(e.pubkey, getProfile(e.pubkey));
  };
  let generation = 0,
    subscriptions = [],
    page = "",
    pageId = "",
    items = new Map(),
    community = null,
    article = null,
    poll = null,
    reply = null,
    showPending = false;
  let pagers = [], articleMode = "following", articleSub = null, articleScopeKey = "";
  const votes = new Map(),
    posts = new Map(),
    approvals = new Map(),
    deletions = new Map(),
    hidden = new Set();
  let joined = new Set();
  function stop() {
    generation++;
    articleSub?.close(); articleSub = null; articleScopeKey = "";
    for (const sub of subscriptions) sub.close();
    subscriptions = [];
    pagers.forEach((p) => p.reset());
    pagers = [];
  }
  function watch(relays, filter, onEvent) {
    const token = generation;
    const sub = pool.subscribeMany(relays, filter, {
      onevent: (e) => {
        if (token !== generation || isBlocked(e.pubkey)) return;
        store?.put(e);
        if (!store || store.visible(e) || e.kind === 1018) onEvent(e);
      },
    });
    subscriptions.push(sub);
    return sub;
  }
  function watchHistory(urls, filter, onEvent, label) {
    const token = generation;
    const receive = (e) => {
      if (token !== generation) return;
      store?.put(e);
      if (!store || store.visible(e) || e.kind === 1018) onEvent(e);
    };
    const { limit = 100, ...query } = filter;
    const pager = createPager({
      pool,
      getRelays: () => urls,
      filter: query,
      pageSize: limit,
      onEvent: receive,
    });
    pagers.push(pager);
    watch(urls, filter, (e) => {
      pager.remember(e);
      receive(e);
    });
    action(label, async () => {
      try {
        const result = await pager.more();
        if (result.boundaryLimited)
          message(
            "Il relay limita gli eventi allo stesso timestamp; il risultato può essere parziale.",
          );
        if (result.failures.length)
          message("Alcuni relay non hanno risposto: puoi riprovare.");
        else if (!result.events.length)
          message("Nessun altro contenuto ricevuto.");
      } catch (err) {
        status(err);
      }
    });
    return pager;
  }
  function savedAction(event) {
    action(isSaved(event) ? "Rimuovi dai salvati" : "Salva contenuto", () => {
      toggleSaved(event);
      if (page === "article") renderArticle();
      else if (page === "poll") {
        controls().replaceChildren();
        savedAction(poll);
      } else if (page === "community") renderCommunity();
    });
  }
  function watchDefinition(ptr, receive) {
    const token = generation;
    const filter = {
      kinds: [ptr.kind],
      authors: [ptr.pubkey],
      "#d": [ptr.identifier],
      limit: 1,
    };
    watch(getRelays(), filter, receive);
    getAuthorRelays(ptr.pubkey)
      .then((urls) => {
        if (token === generation) watch(urls, filter, receive);
      })
      .catch(() => {});
  }
  function shell(title) {
    container.innerHTML = `<div class="feed-head"><h2>${esc(title)}</h2></div><div id="social-controls" class="message-controls"></div><div id="social-main"></div>`;
  }
  const main = () => container.querySelector("#social-main");
  const controls = () => container.querySelector("#social-controls");
  function action(label, fn) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.onclick = fn;
    controls().append(b);
    return b;
  }
  function status(err) {
    message(err?.message || String(err));
  }
  function authorGuard(identity) {
    if (!identity || identity !== getIdentity())
      throw new Error("Connetti la tua identità e riapri l’editor.");
  }
  function draftKey(kind, id) {
    return `outkast-${kind}-draft:${getIdentity() || "guest"}:${id || "new"}`;
  }
  function saved(key, fallback) {
    try {
      return { ...fallback, ...JSON.parse(storage.getItem(key) || "null") };
    } catch {
      return fallback;
    }
  }
  function form(markup, key, initial, onSubmit) {
    main().innerHTML = `<form id="social-editor" class="settings-form">${markup}<button>Pubblica</button><p class="social-status" role="status"></p></form>`;
    main()
      .querySelector("form")
      .addEventListener(
        "invalid",
        (event) => {
          const details = event.target.closest("details");
          if (details) details.open = true;
        },
        true,
      );
    const el = main().querySelector("form"),
      owner = getIdentity();
    const save = () => {
      try {
        storage.setItem(
          key,
          JSON.stringify(Object.fromEntries(new FormData(el))),
        );
      } catch {
        message("Bozza disponibile solo in questa scheda.");
      }
    };
    el.oninput = save;
    el.onsubmit = async (e) => {
      e.preventDefault();
      const button = e.submitter;
      button.disabled = true;
      const token = generation;
      try {
        authorGuard(owner);
        const fields = Object.fromEntries(new FormData(el));
        save();
        const snapshot = JSON.stringify(fields);
        const inputs = [...el.querySelectorAll("input,textarea,select")];
        inputs.forEach((input) => (input.disabled = true));
        try {
          await onSubmit(fields, owner);
        } finally {
          inputs.forEach((input) => (input.disabled = false));
        }
        if (token === generation)
          el.querySelector(".social-status").textContent =
            "Pubblicato su almeno un relay.";
        if (storage.getItem(key) === snapshot) storage.removeItem(key);
      } catch (err) {
        if (el.isConnected)
          el.querySelector(".social-status").textContent = err.message;
        else status(err);
      } finally {
        button.disabled = false;
      }
    };
    return el;
  }
  function receiveItem(e) {
    if (hidden.has(coordinate(e))) return;
    items.set(e.id, e);
    drawList();
  }
  function articleAuthors() {
    if (articleMode === "global") return null;
    const values = articleMode === "following" ? getFollows() : getTrust()?.second;
    if (!values) return null;
    return new Set([...values, ...(articleMode === "following" && getIdentity() ? [getIdentity()] : [])]);
  }
  function updateArticleSubscription() {
    if (page !== "articles") return;
    const authors = articleAuthors(), key = articleMode + ":" + (authors ? [...authors].sort().join(",") : "global");
    if (key === articleScopeKey) return;
    articleScopeKey = key; articleSub?.close(); articleSub = null;
    if (authors && !authors.size) return;
    articleSub = watch(getRelays(), { kinds:[30023], limit:60, ...(authors ? { authors:[...authors].slice(0,1000) } : {}) }, receiveItem);
  }
  function list(kind, title) {
    shell(title);
    if (kind === 30023) {
      const modes = document.createElement("div"); modes.className = "article-modes feed-mode-tabs"; modes.setAttribute("role", "group"); modes.setAttribute("aria-label", "Rete degli articoli");
      modes.innerHTML = [["following","Seguiti"],["wot","Web of trust"],["global","Globale"]].map(([value,label]) => `<button type="button" data-article-mode="${value}" aria-pressed="${value === articleMode}">${label}</button>`).join("");
      controls().before(modes);
      modes.querySelectorAll("button").forEach((button) => button.onclick = () => { const mode = button.dataset.articleMode; stop(); articleMode = mode; items.clear(); list(30023, "Articoli"); });
    }
    action(
      "Crea " +
        (kind === 30023
          ? "articolo"
          : kind === 1068
            ? "sondaggio"
            : "community"),
      () => {
        if (!getIdentity()) return message("Connetti la tua identità.");
        kind === 30023
          ? articleEditor()
          : kind === 1068
            ? pollEditor()
            : communityEditor();
      },
    );
    action("Carica altri", async () => {
      const token = generation;
      const oldest = Math.min(...[...items.values()].map((e) => e.created_at));
      try {
        const events = await pool.querySync(getRelays(), {
          kinds: [kind],
          ...(kind === 30023 && articleAuthors() ? { authors:[...articleAuthors()].slice(0,1000) } : {}),
          limit: 60,
          ...(Number.isFinite(oldest) ? { until: oldest - 1 } : {}),
        });
        if (token !== generation) return;
        events.forEach(receiveItem);
        if (!events.length) message("Nessun altro contenuto ricevuto.");
      } catch (err) {
        status(err);
      }
    });
    if (kind === 34550) action("Carica le mie iscrizioni", loadMemberships);
    main().innerHTML =
      '<p class="empty">Nessun contenuto ricevuto dai relay.</p>';
    if (kind === 30023) updateArticleSubscription();
    else watch(getRelays(), { kinds: [kind], limit: 60 }, receiveItem);
  }
  function drawList() {
    if (
      !["articles", "polls", "communities"].includes(page) ||
      main()?.querySelector("#social-editor")
    )
      return;
    let events = [...items.values()].filter(
      (e) =>
        !isBlocked(e.pubkey) && !hiddenByPreferences(e) &&
        (page !== "articles" || !articleAuthors() || articleAuthors().has(e.pubkey)) &&
        (page !== "articles" || getPreferences().articleLanguage === "all" || e.tags.some((t) => ["lang","language","l"].includes(t[0]) && t[1] === getPreferences().articleLanguage)) &&
        !hidden.has(coordinate(e)) &&
        (!store || store.visible(e)),
    );
    if (page !== "polls") events = latestAddressable(events);
    events.sort((a, b) => b.created_at - a.created_at);
    const rows = events.map((e) => ({ id:e.id, revision:JSON.stringify([e.id,getProfile(e.pubkey),preferencesRevision()]), render:() => {
      name(e);
      if (e.kind === 34550) {
        const cover = publicNetworkUrl(tag(e,"image") || tag(e,"banner"));
        return `<article class="community-card" data-note-id="${e.id}"><button type="button" class="community-open" data-open-social="${e.id}">${cover ? `<img class="community-cover" data-avatar-src="${esc(cover)}" alt="Copertina della community" loading="lazy" referrerpolicy="no-referrer">` : '<span class="community-cover community-cover-empty"></span>'}<span class="community-copy"><strong data-user-content>${esc(tag(e,"name") || tag(e,"d"))}</strong>${tag(e,"description") ? `<span class="community-description" data-user-content>${esc(tag(e,"description"))}</span>` : ""}<span class="community-visit">Visita community →</span></span></button><div class="community-author">${avatar(e.pubkey, getProfile(e.pubkey))}${identityLabel(e.pubkey,getProfile(e.pubkey))}</div></article>`;
      }
      const cover = publicNetworkUrl(tag(e,"image"));
      return `<article class="note social-card" data-note-id="${e.id}">${avatar(e.pubkey, getProfile(e.pubkey))}<div class="note-body">${cover ? `<img class="article-cover" data-avatar-src="${esc(cover)}" alt="Copertina dell’articolo" loading="lazy">` : ""}<h3 data-user-content>${esc(e.kind === 30023 ? tag(e,"title") || "Articolo" : e.content)}</h3><p data-user-content>${esc(e.kind === 30023 ? tag(e,"summary") : "Sondaggio pubblico")}</p><small class="social-byline">${identityLabel(e.pubkey,getProfile(e.pubkey))} · ${timeMarkup(e.created_at)}</small><div class="message-controls"><button data-open-social="${e.id}">${e.kind === 30023 ? "Leggi" : "Apri"}</button></div></div></article>`;
    }}));
    main().classList.toggle("community-grid", page === "communities");
    updateFeed(main(), rows.length ? rows : '<p class="empty">Nessun contenuto ricevuto per questo filtro.</p>');
    main()
      .querySelectorAll("[data-open-social]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            const e = items.get(b.dataset.openSocial);
            navigate(
              e.kind === 30023
                ? "article"
                : e.kind === 34550
                  ? "community"
                  : "poll",
              e.kind === 1068 ? e.id : pointer(e),
            );
          }),
      );
  }
  // `seed` is text the person had already typed in the composer when they chose "Long form".
  function articleEditor(existing, seed = "") {
    const key = draftKey("article", existing ? coordinate(existing) : "new");
    const f = saved(key, {
      identifier: existing ? tag(existing, "d") : crypto.randomUUID(),
      title: tag(existing, "title"),
      summary: tag(existing, "summary"),
      image: tag(existing, "image"),
      content: existing?.content || "",
      topics: (existing?.tags || [])
        .filter((t) => t[0] === "t")
        .map((t) => t[1])
        .join(" "),
    });
    // Never lose either text: an earlier draft keeps its place and the seed follows it, once.
    if (seed.trim() && !f.content.includes(seed.trim()))
      f.content = f.content.trim() ? f.content.trimEnd() + "\n\n" + seed.trim() : seed.trim();
    const el = form(
      field("title", "Titolo", f.title) +
        area("summary", "Riassunto", f.summary) +
        field("image", "Immagine di copertina (https, facoltativa)", f.image, "url", false) +
        area("content", "Articolo in Markdown", f.content) +
        field("topics", "Argomenti separati da spazi", f.topics) +
        '<details class="editor-advanced"><summary>Opzioni avanzate</summary><p class="search-help">Questo riferimento mantiene lo stesso articolo riconoscibile anche dopo le modifiche.</p>' +
        field("identifier", "Identificatore dell’articolo", f.identifier) +
        "</details>",
      key,
      f,
      async (fields, owner) => {
        const token = generation;
        if (
          existing &&
          article &&
          coordinate(existing) === coordinate(article) &&
          existing.id !== article.id
        )
          throw new Error(
            "L’articolo è stato aggiornato: riapri l’editor prima di pubblicare.",
          );
        const event = await sendTemplate(
          articleTemplate(fields, owner, existing),
        );
        existing = event;
        if (token !== generation) return;
        if (
          page === "article" &&
          article &&
          coordinate(article) === coordinate(event)
        ) {
          article = event;
          renderArticle();
        } else {
          items.set(event.id, event);
          el.elements.identifier.readOnly = true;
          action("Apri articolo pubblicato", () =>
            navigate("article", pointer(event)),
          );
          message("Articolo pubblicato.");
        }
      },
    );
    el.elements.topics.required = false;
    if (existing) el.elements.identifier.readOnly = true;
    const preview = document.createElement("button");
    preview.type = "button";
    preview.textContent = "Anteprima";
    const output = document.createElement("div");
    output.className = "article-content";
    preview.onclick = () => {
      output.innerHTML = renderMarkdown(el.elements.content.value);
    };
    el.append(preview, output);
  }
  function openArticle(id) {
    shell("Articolo");
    main().innerHTML = '<p class="empty">Caricamento articolo…</p>';
    let ptr;
    try {
      ptr = decodePointer(id, 30023);
    } catch (err) {
      return status(err);
    }
    watchDefinition(ptr, (e) => {
      if (newer(e, article)) {
        article = e;
        if (!main()?.querySelector("#social-editor")) renderArticle();
      }
    });
    const addr = `30023:${ptr.pubkey}:${ptr.identifier}`;
    watchHistory(
      getRelays(),
      { kinds: [1111], "#A": [addr], limit: 100 },
      (e) => {
        posts.set(e.id, e);
        drawArticleComments();
      },
      "Commenti precedenti",
    );
  }
  function renderArticle() {
    if (page !== "article" || !article) return;
    controls().replaceChildren();
    savedAction(article);
    // Keep the history control after metadata updates redraw the toolbar.
    if (pagers.length)
      action("Commenti precedenti", () => pagers[0].more().catch(status));
    if (article.pubkey === getIdentity()) {
      action("Modifica", () => articleEditor(article));
      action("Richiedi eliminazione", async () => {
        try {
          await sendTemplate({
            kind: 5,
            pubkey: getIdentity(),
            created_at: Math.floor(Date.now() / 1000),
            tags: [
              ["e", article.id],
              ["a", coordinate(article)],
              ["k", "30023"],
            ],
            content: "",
          });
          hidden.add(coordinate(article));
          navigate("articles");
        } catch (err) {
          status(err);
        }
      });
    }
    action("Copia indirizzo", async () => {
      try {
        await navigator.clipboard.writeText("nostr:" + pointer(article));
        message("Indirizzo copiato.");
      } catch {
        message("Indirizzo: nostr:" + pointer(article));
      }
    });
    main().innerHTML = `<h2 data-user-content>${esc(tag(article, "title") || "Articolo")}</h2><p class="search-help">${esc(name(article))} · Aggiornato ${esc(new Date(article.created_at * 1000).toLocaleString(getLocale()))}</p><p data-user-content>${esc(tag(article, "summary"))}</p><div class="article-content">${sensitiveContent(renderMarkdown(article.content), article)}</div><h3>Commenti</h3><form id="article-comment" class="settings-form">${area("content", "Scrivi un commento")}<p id="article-reply"></p><button>Commenta</button><button type="button" id="article-reply-cancel">Annulla risposta</button></form><div id="article-comments"></div>`;
    main().querySelector("#article-reply-cancel").onclick = () => {
      reply = null;
      main().querySelector("#article-reply").textContent = "";
    };
    main().querySelector("#article-comment").onsubmit = async (e) => {
      e.preventDefault();
      const button = e.submitter;
      button.disabled = true;
      try {
        const identity = getIdentity();
        authorGuard(identity);
        const text = new FormData(e.target).get("content").trim();
        if (!text) throw new Error("Scrivi un commento.");
        const addr = coordinate(article);
        const comment = await sendTemplate({
          kind: 1111,
          pubkey: identity,
          created_at: Math.floor(Date.now() / 1000),
          tags: [
            ["A", addr],
            ["P", article.pubkey],
            ["K", "30023"],
            ...(reply
              ? [
                  ["e", reply.id],
                  ["p", reply.pubkey],
                  ["k", String(reply.kind)],
                ]
              : [
                  ["a", addr],
                  ["p", article.pubkey],
                  ["k", "30023"],
                ]),
          ],
          content: text,
        });
        posts.set(comment.id, comment);
        reply = null;
        main().querySelector("#article-reply").textContent = "";
        e.target.reset();
        e.target.dispatchEvent(
          new e.target.ownerDocument.defaultView.Event("input"),
        );
        drawArticleComments();
      } catch (err) {
        status(err);
      } finally {
        button.disabled = false;
      }
    };
    persistPostDraft(
      main().querySelector("#article-comment"),
      "article-comment",
      coordinate(article),
    );
    drawArticleComments();
  }
  function drawArticleComments() {
    const node = container.querySelector("#article-comments");
    if (!node || !article) return;
    node.innerHTML =
      [...posts.values()]
        .filter((e) => !isBlocked(e.pubkey))
        .filter(
          (e) =>
            e.tags.some((t) => t[0] === "A" && t[1] === coordinate(article)) &&
            (!store || store.visible(e)),
        )
        .sort((a, b) => a.created_at - b.created_at)
        .map(
          (e) =>
            `<article class="note"><div class="note-body"><small data-user-content data-profile-name="${e.pubkey}">${esc(name(e))}</small><p data-user-content>${renderText(e.content, { event: e })}</p><button data-article-reply="${e.id}">Rispondi</button></div></article>`,
        )
        .join("") || '<p class="empty">Nessun commento ricevuto.</p>';
    node.querySelectorAll("[data-article-reply]").forEach(
      (b) =>
        (b.onclick = () => {
          reply = posts.get(b.dataset.articleReply);
          main().querySelector("#article-reply").textContent =
            "Risposta a " + name(reply);
          main().querySelector("#article-comment textarea").focus();
        }),
    );
  }
  function pollEditor() {
    const key = draftKey("poll", "new"),
      f = saved(key, {
        question: "",
        options: "",
        type: "singlechoice",
        ends: "",
      });
    const el = form(
      field("question", "Domanda", f.question) +
        area("options", "Un’opzione per riga (2–20)", f.options) +
        `<label>Tipo<select name="type"><option value="singlechoice">Scelta singola</option><option value="multiplechoice">Scelta multipla</option></select></label>` +
        field("ends", "Scadenza", f.ends, "datetime-local"),
      key,
      f,
      async (fields, owner) => {
        const event = await sendTemplate(
          pollTemplate(fields, owner, getRelays()),
        );
        items.set(event.id, event);
        action("Apri sondaggio pubblicato", () => navigate("poll", event.id));
        message("Sondaggio pubblicato.");
      },
    );
    el.elements.type.value = f.type;
  }
  function openPoll(id) {
    shell("Sondaggio");
    main().innerHTML = '<p class="empty">Caricamento sondaggio…</p>';
    if (!/^[a-f0-9]{64}$/.test(id)) return;
    watch(getRelays(), { kinds: [1068], ids: [id], limit: 1 }, (e) => {
      if (poll) return;
      try {
        const d = pollDefinition(e);
        poll = e;
        renderPoll();
        watchHistory(
          d.relays.length ? d.relays : getRelays(),
          { kinds: [1018], "#e": [e.id], limit: 200 },
          (vote) => {
            votes.set(vote.id, vote);
            drawResults();
          },
          "Voti precedenti",
        );
      } catch (err) {
        main().textContent = err.message;
      }
    });
  }
  function renderPoll() {
    controls().replaceChildren();
    savedAction(poll);
    const d = pollDefinition(poll);
    main().innerHTML = `<h3 data-user-content>${esc(poll.content)}</h3><p class="search-help">${esc(name(poll))} · ${d.ends === Infinity ? "Senza scadenza" : esc(new Date(d.ends * 1000).toLocaleString(getLocale()))}. I voti sono pubblici.</p><form id="vote-form" class="settings-form">${d.options.map((o) => `<label><span><input type="${d.type === "singlechoice" ? "radio" : "checkbox"}" name="choice" value="${esc(o.id)}"> ${esc(o.label)}</span></label>`).join("")}<button ${d.ends <= Date.now() / 1000 ? "disabled" : ""}>Invia voto</button></form><div id="poll-results" aria-live="polite"></div>`;
    main().querySelector("#vote-form").onsubmit = async (e) => {
      e.preventDefault();
      const button = e.submitter;
      button.disabled = true;
      try {
        const identity = getIdentity();
        authorGuard(identity);
        const template = voteTemplate(
          poll,
          new FormData(e.target).getAll("choice"),
          identity,
        );
        const event = await sendTemplate(template, d.relays);
        votes.set(event.id, event);
        drawResults();
        message("Voto pubblicato.");
      } catch (err) {
        status(err);
      } finally {
        button.disabled = d.ends <= Date.now() / 1000;
      }
    };
    drawResults();
  }
  function drawResults() {
    const node = container.querySelector("#poll-results");
    if (!node || !poll) return;
    const d = pollDefinition(poll),
      result = pollResults(poll, votes.values());
    node.innerHTML =
      `<p class="search-help">${result.voters} votanti ricevuti dai relay. Un voto per chiave pubblica.</p>` +
      d.options
        .map(
          (o) =>
            `<p data-user-content>${esc(o.label)}: <strong>${result.counts[o.id]}</strong></p>`,
        )
        .join("");
    const mine = result.latest.get(getIdentity());
    if (mine)
      node.insertAdjacentHTML(
        "beforeend",
        '<p class="search-help">Hai votato. Un nuovo voto sostituisce il precedente nei conteggi.</p>',
      );
  }
  function communityEditor(existing) {
    const key = draftKey("community", existing ? coordinate(existing) : "new"),
      f = saved(key, {
        identifier: existing ? tag(existing, "d") : crypto.randomUUID(),
        name: tag(existing, "name"),
        description: tag(existing, "description"),
        image: tag(existing, "image") || tag(existing, "banner"),
        moderators: (existing?.tags || [])
          .filter((t) => t[0] === "p" && t[3] === "moderator")
          .map((t) => t[1])
          .join("\n"),
        relays: (existing
          ? communityRelays(existing, getRelays())
          : getRelays().filter((u) => u.startsWith("wss:")).slice(0, 4)
        ).join("\n"),
      });
    const el = form(
      field("name", "Nome", f.name) +
        area("description", "Descrizione", f.description) +
        field("image", "URL copertina della community", f.image, "url", false) +
        area(
          "moderators",
          "Moderatori (npub o chiavi pubbliche, uno per riga)",
          f.moderators,
        ) +
        area("relays", "Relay della community, uno per riga", f.relays) +
        '<details class="editor-advanced"><summary>Opzioni avanzate</summary><p class="search-help">Questo riferimento mantiene la stessa community riconoscibile anche dopo le modifiche.</p>' +
        field("identifier", "Identificatore della community", f.identifier) +
        "</details>",
      key,
      f,
      async (fields, owner) => {
        const event = await sendTemplate(
          communityTemplate(fields, owner, existing),
        );
        existing = event;
        items.set(event.id, event);
        el.elements.identifier.readOnly = true;
        action("Apri community pubblicata", () =>
          navigate("community", pointer(event)),
        );
        if (community && coordinate(event) === coordinate(community)) {
          community = event;
          renderCommunity();
        }
        message("Community pubblicata.");
      },
    );
    if (existing) el.elements.identifier.readOnly = true;
  }
  function openCommunity(id) {
    shell("Community");
    main().innerHTML = '<p class="empty">Caricamento community…</p>';
    let ptr;
    try {
      ptr = decodePointer(id, 34550);
    } catch (err) {
      return status(err);
    }
    watchDefinition(ptr, (e) => {
      if (!newer(e, community)) return;
      const first = !community;
      community = e;
      if (!main()?.querySelector("#social-editor")) renderCommunity();
      if (first) watchCommunity();
    });
  }
  function watchCommunity() {
    const addr = coordinate(community),
      relays = communityRelays(community, getRelays());
    watchHistory(
      relays,
      { kinds: [1111], "#A": [addr], limit: 100 },
      (e) => {
        posts.set(e.id, e);
        drawCommunityPosts();
      },
      "Proposte precedenti",
    );
    watchHistory(
      relays,
      { kinds: [1], "#a": [addr], limit: 100 },
      (e) => {
        posts.set(e.id, e);
        drawCommunityPosts();
      },
      "Post precedenti",
    );
    watchHistory(
      relays,
      { kinds: [4550], "#a": [addr], limit: 100 },
      (e) => {
        approvals.set(e.id, e);
        const post = approvedPost(community, e);
        if (post) {
          store?.put(post);
          posts.set(post.id, post);
        }
        drawCommunityPosts();
      },
      "Approvazioni precedenti",
    );
    watch(
      relays,
      { kinds: [5], since: community.created_at - 86400, limit: 500 },
      (e) => {
        deletions.set(e.id, e);
        drawCommunityPosts();
      },
    );
  }
  function renderCommunity() {
    if (page !== "community" || !community) return;
    controls().replaceChildren();
    savedAction(community);
    if (pagers.length) {
      action("Proposte precedenti", () =>
        Promise.all(pagers.slice(0, 2).map((p) => p.more())).catch(status),
      );
      action("Approvazioni precedenti", () => pagers[2]?.more().catch(status));
    }
    action(
      joined.has(coordinate(community)) ? "Lascia community" : "Iscriviti",
      toggleMembership,
    );
    if (community.pubkey === getIdentity())
      action("Modifica community", () => communityEditor(community));
    main().innerHTML = `${publicNetworkUrl(tag(community,"image") || tag(community,"banner")) ? `<img class="community-cover community-hero" data-avatar-src="${esc(publicNetworkUrl(tag(community,"image") || tag(community,"banner")))}" alt="Copertina della community">` : '<div class="community-cover community-cover-empty"></div>'}<h3 data-user-content>${esc(tag(community, "name") || tag(community, "d"))}</h3><p data-user-content>${esc(tag(community, "description"))}</p><p class="search-help">Le proposte diventano approvate con la firma di un moderatore.</p><label><input id="show-pending" type="checkbox" ${showPending ? "checked" : ""}> Mostra anche proposte non approvate</label><form id="community-post" class="settings-form"><p id="community-reply"></p>${area("content", "Scrivi nella community")}<button>Invia proposta</button><button type="button" id="cancel-community-reply">Annulla risposta</button></form><div id="community-posts"></div>`;
    main().querySelector("#show-pending").onchange = (e) => {
      showPending = e.target.checked;
      drawCommunityPosts();
    };
    main().querySelector("#cancel-community-reply").onclick = () => {
      reply = null;
      main().querySelector("#community-reply").textContent = "";
    };
    main().querySelector("#community-post").onsubmit = async (e) => {
      e.preventDefault();
      const button = e.submitter;
      button.disabled = true;
      try {
        const identity = getIdentity();
        authorGuard(identity);
        const event = await sendTemplate(
          communityPost(
            community,
            new FormData(e.target).get("content"),
            identity,
            reply,
          ),
          communityRelays(community, getRelays()),
        );
        posts.set(event.id, event);
        e.target.reset();
        e.target.dispatchEvent(
          new e.target.ownerDocument.defaultView.Event("input"),
        );
        reply = null;
        main().querySelector("#community-reply").textContent = "";
        drawCommunityPosts();
        message("Proposta pubblicata.");
      } catch (err) {
        status(err);
      } finally {
        button.disabled = false;
      }
    };
    persistPostDraft(
      main().querySelector("#community-post"),
      "community-post",
      coordinate(community),
    );
    drawCommunityPosts();
  }
  function persistPostDraft(form, kind, id) {
    const key = draftKey(kind, id);
    try {
      const value = storage.getItem(key);
      if (value) form.elements.content.value = value;
    } catch {}
    form.oninput = () => {
      try {
        storage.setItem(key, form.elements.content.value);
      } catch {}
    };
  }
  function revoked(event) {
    return (
      store?.isDeleted(event) ||
      [...deletions.values()].some(
        (d) =>
          d.pubkey === event.pubkey &&
          d.created_at >= event.created_at &&
          d.tags.some((t) => t[0] === "e" && t[1] === event.id),
      )
    );
  }
  function drawCommunityPosts() {
    const node = container.querySelector("#community-posts");
    if (!node || !community) return;
    const allowed = moderators(community),
      approved = new Set();
    for (const a of approvals.values()) {
      if (revoked(a)) continue;
      const post = approvedPost(
        community,
        a,
        posts.get(a.tags.find((t) => t[0] === "e")?.[1]),
      );
      if (post) {
        approved.add(post.id);
        store?.put(post);
        posts.set(post.id, post);
      }
    }
    const visible = [...posts.values()]
      .filter((p) => !isBlocked(p.pubkey))
      .filter(
        (p) =>
          belongsToCommunity(p, coordinate(community)) &&
          !revoked(p) &&
          (approved.has(p.id) || showPending || p.pubkey === getIdentity()),
      )
      .sort((a, b) => b.created_at - a.created_at);
    node.innerHTML =
      visible
        .map(
          (p) =>
            `<article class="note">${avatar(p.pubkey, getProfile(p.pubkey))}<div class="note-body"><small><span data-user-content data-profile-name="${p.pubkey}">${esc(name(p))}</span> · ${approved.has(p.id) ? "Approvato" : "In attesa di approvazione"}</small><p data-user-content>${renderText(p.content, { event: p })}</p><div class="message-controls"><button data-community-reply="${p.id}">Rispondi</button>${allowed.has(getIdentity()) && !approved.has(p.id) ? `<button data-approve="${p.id}">Approva</button>` : ""}${[...approvals.values()].some((a) => a.pubkey === getIdentity() && a.tags.some((t) => t[0] === "e" && t[1] === p.id) && !revoked(a)) ? `<button data-revoke="${p.id}">Ritira approvazione</button>` : ""}${p.pubkey === getIdentity() ? `<button data-delete-post="${p.id}">Elimina</button>` : ""}</div></div></article>`,
        )
        .join("") || '<p class="empty">Nessun post approvato ricevuto.</p>';
    node.querySelectorAll("[data-community-reply]").forEach(
      (b) =>
        (b.onclick = () => {
          reply = posts.get(b.dataset.communityReply);
          main().querySelector("#community-reply").textContent =
            "Risposta a " + name(reply);
          main().querySelector("#community-post textarea").focus();
        }),
    );
    node.querySelectorAll("[data-approve]").forEach(
      (b) =>
        (b.onclick = async () => {
          b.disabled = true;
          try {
            const event = await sendTemplate(
              approvalTemplate(
                community,
                posts.get(b.dataset.approve),
                getIdentity(),
              ),
              communityRelays(community, getRelays()),
            );
            approvals.set(event.id, event);
            drawCommunityPosts();
          } catch (err) {
            status(err);
            b.disabled = false;
          }
        }),
    );
    node.querySelectorAll("[data-revoke]").forEach(
      (b) =>
        (b.onclick = async () => {
          try {
            const own = [...approvals.values()].filter(
              (a) =>
                a.pubkey === getIdentity() &&
                !revoked(a) &&
                a.tags.some((t) => t[0] === "e" && t[1] === b.dataset.revoke),
            );
            const event = await sendTemplate(
              {
                kind: 5,
                pubkey: getIdentity(),
                created_at: Math.floor(Date.now() / 1000),
                tags: [...own.map((a) => ["e", a.id]), ["k", "4550"]],
                content: "",
              },
              communityRelays(community, getRelays()),
            );
            deletions.set(event.id, event);
            drawCommunityPosts();
          } catch (err) {
            status(err);
          }
        }),
    );
    node.querySelectorAll("[data-delete-post]").forEach(
      (b) =>
        (b.onclick = async () => {
          try {
            const post = posts.get(b.dataset.deletePost);
            const event = await sendTemplate(
              {
                kind: 5,
                pubkey: getIdentity(),
                created_at: Math.floor(Date.now() / 1000),
                tags: [
                  ["e", post.id],
                  ["k", String(post.kind)],
                ],
                content: "",
              },
              communityRelays(community, getRelays()),
            );
            deletions.set(event.id, event);
            drawCommunityPosts();
          } catch (err) {
            status(err);
          }
        }),
    );
  }
  async function membership() {
    const identity = getIdentity();
    authorGuard(identity);
    const events = await pool.querySync(getRelays(), {
      kinds: [10004],
      authors: [identity],
      limit: 1,
    });
    authorGuard(identity);
    return events.sort((a, b) => b.created_at - a.created_at)[0];
  }
  async function loadMemberships() {
    const token = generation;
    try {
      const event = await membership();
      if (token !== generation) return;
      joined = new Set(
        (event?.tags || [])
          .filter((t) => t[0] === "a" && t[1].startsWith("34550:"))
          .map((t) => t[1]),
      );
      let n = 0;
      for (const value of joined) {
        if (n++ >= 50) break;
        const [kind, key, ...rest] = value.split(":");
        if (!/^[a-f0-9]{64}$/.test(key)) continue;
        watch(
          getRelays(),
          { kinds: [34550], authors: [key], "#d": [rest.join(":")], limit: 1 },
          receiveItem,
        );
      }
      message(joined.size + " iscrizioni pubbliche caricate.");
    } catch (err) {
      status(err);
    }
  }
  async function toggleMembership() {
    try {
      const identity = getIdentity(),
        token = generation,
        current = await membership();
      if (token !== generation) return;
      const addr = coordinate(community);
      const tags = (current?.tags || []).map((t) => [...t]);
      const exists = tags.some((t) => t[0] === "a" && t[1] === addr);
      const next = exists
        ? tags.filter((t) => !(t[0] === "a" && t[1] === addr))
        : [...tags, ["a", addr]];
      await sendTemplate({
        kind: 10004,
        pubkey: identity,
        created_at: Math.max(
          Math.floor(Date.now() / 1000),
          (current?.created_at || 0) + 1,
        ),
        tags: next,
        content: current?.content || "",
      });
      exists ? joined.delete(addr) : joined.add(addr);
      if (token === generation) renderCommunity();
      message(exists ? "Iscrizione rimossa." : "Iscrizione pubblica salvata.");
    } catch (err) {
      status(err);
    }
  }
  return {
    stop,
    refresh() {
      if (!main()) return;
      if (
        (article && store?.isDeleted(article)) ||
        (community && store?.isDeleted(community)) ||
        (poll && store?.isDeleted(poll))
      ) {
        main().textContent = "Contenuto eliminato dall’autore.";
        return;
      }
      updateArticleSubscription();
      drawList();
      drawArticleComments();
      drawCommunityPosts();
      drawResults();
    },
    resetIdentity() {
      joined.clear();
      stop();
    },
    open(next, id = "", { compose } = {}) {
      stop();
      if (next === "articles") articleMode = "following";
      page = next;
      pageId = id;
      items.clear();
      votes.clear();
      posts.clear();
      approvals.clear();
      deletions.clear();
      article = null;
      poll = null;
      community = null;
      reply = null;
      showPending = false;
      if (next === "articles") {
        list(30023, "Articoli");
        if (typeof compose === "string" && getIdentity()) articleEditor(undefined, compose);
      }
      else if (next === "polls") list(1068, "Sondaggi");
      else if (next === "communities") list(34550, "Community");
      else if (next === "article") openArticle(id);
      else if (next === "poll") openPoll(id);
      else if (next === "community") openCommunity(id);
    },
  };
}
