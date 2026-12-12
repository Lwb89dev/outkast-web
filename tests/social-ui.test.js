import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {
  generateSecretKey,
  getPublicKey,
  finalizeEvent,
  matchFilter,
} from "nostr-tools";
import { createSocialPages } from "../src/app/social-pages.js";
import { pointer, tag, coordinate } from "../src/services/social-content.js";
const tick = () => new Promise((r) => setTimeout(r, 10));
function setup(t) {
  const dom = new JSDOM('<div id="content"></div>', {
    url: "https://outkast.example",
    runScripts: "outside-only",
  });
  const old = {
    document: globalThis.document,
    window: globalThis.window,
    FormData: globalThis.FormData,
  };
  Object.assign(globalThis, {
    document: dom.window.document,
    window: dom.window,
    FormData: dom.window.FormData,
  });
  const key = generateSecretKey(),
    identity = getPublicKey(key),
    events = [],
    published = [],
    subs = [],
    errors = [];
  let pages;
  const saved = new Set();
  const pool = {
    subscribeMany(urls, filter, handlers) {
      const sub = {
        filter,
        handlers,
        closed: false,
        close() {
          this.closed = true;
        },
      };
      subs.push(sub);
      queueMicrotask(() => {
        for (const e of events
          .filter((e) => matchFilter(filter, e))
          .sort((a, b) => b.created_at - a.created_at)
          .slice(0, filter.limit || Infinity))
          if (!sub.closed && matchFilter(filter, e)) handlers.onevent(e);
      });
      return sub;
    },
    querySync: async (urls, filter) =>
      events
        .filter((e) => matchFilter(filter, e))
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, filter.limit || Infinity),
  };
  const sendTemplate = async (template) => {
    assert.equal(template.pubkey, identity);
    const event = finalizeEvent(JSON.parse(JSON.stringify(template)), key);
    events.push(event);
    published.push(event);
    queueMicrotask(() => {
      for (const sub of subs)
        if (!sub.closed && matchFilter(sub.filter, event))
          sub.handlers.onevent(event);
    });
    return event;
  };
  pages = createSocialPages({
    container: document.querySelector("#content"),
    pool,
    getRelays: () => ["wss://example.org"],
    getIdentity: () => identity,
    sendTemplate,
    isSaved: (e) => saved.has(e.id),
    toggleSaved: (e) =>
      saved.has(e.id) ? saved.delete(e.id) : saved.add(e.id),
    message: (m) => errors.push(m),
    navigate: (page, id) => pages.open(page, id),
    storage: dom.window.localStorage,
  });
  const click = (label) => {
    const b = [...document.querySelectorAll("button")].find(
      (e) => e.textContent === label,
    );
    assert.ok(b, label);
    b.click();
  };
  const submit = () => {
    const form = document.querySelector("#social-editor");
    form.requestSubmit(form.querySelector("button"));
  };
  t.after(() => {
    pages.stop();
    dom.window.close();
    for (const [k, v] of Object.entries(old))
      v === undefined ? delete globalThis[k] : (globalThis[k] = v);
  });
  return { pages, events, published, errors, identity, click, submit, saved };
}

test("article workflow creates, opens, comments, edits and requests deletion", async (t) => {
  const s = setup(t);
  s.pages.open("articles");
  await tick();
  assert.equal(s.published.length, 0);
  s.click("Crea articolo");
  let form = document.querySelector("#social-editor");
  form.elements.title.value = "Test article";
  form.elements.content.value = "# Article\n\nSome text";
  s.submit();
  await tick();
  const first = s.published.find((e) => e.kind === 30023);
  assert.ok(first);
  s.pages.open("article", pointer(first));
  await tick();
  assert.equal(
    document.querySelector(".article-content h1").textContent,
    "Article",
  );
  const comment = document.querySelector("#article-comment");
  comment.elements.content.value = "A comment";
  comment.requestSubmit(comment.querySelector("button"));
  await tick();
  assert.ok(
    s.published.some(
      (e) =>
        e.kind === 1111 &&
        e.tags.some((t) => t[0] === "A" && t[1] === coordinate(first)),
    ),
  );
  document.querySelector("[data-article-reply]").click();
  comment.elements.content.value = "Nested reply";
  comment.requestSubmit(comment.querySelector("button"));
  await tick();
  assert.ok(
    s.published
      .filter((e) => e.kind === 1111)
      .at(-1)
      .tags.some((t) => t[0] === "e"),
  );
  s.click("Modifica");
  form = document.querySelector("#social-editor");
  form.elements.title.value = "Updated title";
  s.submit();
  await tick();
  const edited = s.published.filter((e) => e.kind === 30023).at(-1);
  assert.equal(coordinate(first), coordinate(edited));
  assert.equal(tag(first, "published_at"), tag(edited, "published_at"));
  assert.match(
    document.querySelector("#social-main").textContent,
    /Updated title/,
  );
  s.click("Richiedi eliminazione");
  await tick();
  assert.ok(
    s.published.some(
      (e) =>
        e.kind === 5 &&
        e.tags.some((t) => t[0] === "a" && t[1] === coordinate(first)),
    ),
  );
});
test("poll workflow creates a poll and casts a public vote without signing while reading", async (t) => {
  const s = setup(t);
  s.pages.open("polls");
  await tick();
  s.click("Crea sondaggio");
  const form = document.querySelector("#social-editor");
  form.elements.question.value = "Question?";
  form.elements.options.value = "Yes\nNo";
  form.elements.ends.value = new Date(Date.now() + 86400000)
    .toISOString()
    .slice(0, 16);
  s.submit();
  await tick();
  const poll = s.published.find((e) => e.kind === 1068);
  assert.ok(poll);
  s.pages.open("poll", poll.id);
  await tick();
  assert.equal(s.published.length, 1);
  document.querySelector("#vote-form input").checked = true;
  const voteForm = document.querySelector("#vote-form");
  voteForm.requestSubmit(voteForm.querySelector("button"));
  await tick();
  assert.ok(s.published.some((e) => e.kind === 1018));
  assert.match(
    document.querySelector("#poll-results").textContent,
    /1 votanti/,
  );
});
test("community workflow proposes a post, approves, revokes and saves membership", async (t) => {
  const s = setup(t);
  s.pages.open("communities");
  await tick();
  s.click("Crea community");
  const form = document.querySelector("#social-editor");
  form.elements.name.value = "Test community";
  s.submit();
  await tick();
  const community = s.published.find((e) => e.kind === 34550);
  assert.ok(community);
  s.pages.open("community", pointer(community));
  await tick();
  assert.equal(s.published.length, 1);
  const postForm = document.querySelector("#community-post");
  postForm.elements.content.value = "Community post";
  postForm.requestSubmit(postForm.querySelector("button"));
  await tick();
  assert.match(
    document.querySelector("#community-posts").textContent,
    /In attesa/,
  );
  s.click("Approva");
  await tick();
  assert.ok(s.published.some((e) => e.kind === 4550));
  assert.match(
    document.querySelector("#community-posts").textContent,
    /Approvato/,
  );
  s.click("Ritira approvazione");
  await tick();
  assert.match(
    document.querySelector("#community-posts").textContent,
    /In attesa/,
  );
  s.click("Iscriviti");
  await tick();
  assert.ok(
    s.published.some(
      (e) =>
        e.kind === 10004 &&
        e.tags.some((t) => t[0] === "a" && t[1] === coordinate(community)),
    ),
  );
});

test("article saves and older comment pages stay connected to the active view", async (t) => {
  const s = setup(t);
  s.pages.open("articles");
  s.click("Crea articolo");
  const form = document.querySelector("#social-editor");
  form.elements.title.value = "Saved article";
  form.elements.content.value = "Body";
  s.submit();
  await tick();
  const article = s.published.find((e) => e.kind === 30023);
  const author = generateSecretKey();
  for (let i = 0; i < 150; i++)
    s.events.push(
      finalizeEvent(
        {
          kind: 1111,
          created_at: 100 + i,
          tags: [
            ["A", coordinate(article)],
            ["a", coordinate(article)],
            ["K", "30023"],
            ["k", "30023"],
          ],
          content: "comment " + i,
        },
        author,
      ),
    );
  s.pages.open("article", pointer(article));
  await tick();
  s.click("Salva contenuto");
  assert.ok(s.saved.has(article.id));
  assert.equal(
    document.querySelectorAll("#article-comments .note").length,
    100,
  );
  s.click("Commenti precedenti");
  await tick();
  assert.equal(
    document.querySelectorAll("#article-comments .note").length,
    150,
  );
  s.click("Rimuovi dai salvati");
  assert.equal(s.saved.has(article.id), false);
});
