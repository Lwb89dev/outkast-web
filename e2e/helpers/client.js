import { readFileSync } from "node:fs";
import { expect } from "@playwright/test";
import { generateSecretKey, getPublicKey, finalizeEvent } from "nostr-tools";

// Signed fixtures and a local-only relay/signer: no publications or real keys leave the test.
export async function isolatedClient(page, options = {}) {
  const key = generateSecretKey();
  const pubkey = getPublicKey(key);
  const now = Math.floor(Date.now() / 1000);
  const fixture = [];
  const authors = [];
  for (const [i, name, content] of [
    [
      0,
      "Sofia",
      "Un internet costruito dalle persone. È da qui che voglio ricominciare. #nostr",
    ],
    [
      1,
      "Marco",
      "Piccole idee, grandi conversazioni. Che cosa state costruendo in questi giorni?",
    ],
    [
      2,
      "Giulia",
      "Prendersi il tempo per leggere, ascoltare e cambiare prospettiva. Anche questo è stare in rete.",
    ],
  ]) {
    const author = i === 0 ? key : generateSecretKey();
    authors.push(author);
    fixture.push(
      finalizeEvent(
        {
          kind: 0,
          created_at: now - 60,
          tags: [],
          content: JSON.stringify({
            name: options.userName && i === 0 ? options.userName : name,
            picture: options.avatars
              ? "https://avatars.example/" + i + ".png"
              : "",
            about: "Profilo di prova per la verifica locale dell’interfaccia.",
          }),
        },
        author,
      ),
    );
    fixture.push(
      finalizeEvent(
        { kind: 1, created_at: now - i * 120, tags: [], content },
        author,
      ),
    );
  }
  fixture.push(
    finalizeEvent(
      {
        kind: 30023,
        created_at: now,
        tags: [
          ["d", "test"],
          ["title", "Idee che meritano spazio"],
          [
            "summary",
            "Un articolo di prova per verificare la lettura su OUTKAST.",
          ],
        ],
        content:
          "# Un altro modo di stare in rete\n\nUna conversazione alla volta.",
      },
      key,
    ),
  );
  if (options.contacts) {
    for (const [author, person] of [
      [authors[0], authors[1]],
      [authors[1], authors[2]],
      [authors[2], authors[0]],
    ])
      fixture.push(
        finalizeEvent(
          {
            kind: 3,
            created_at: now,
            tags: [["p", getPublicKey(person)]],
            content: "",
          },
          author,
        ),
      );
  }
  if (options.trending) {
    const note = fixture.find(
      (event) => event.kind === 1 && event.pubkey === getPublicKey(authors[2]),
    );
    fixture.push(
      finalizeEvent(
        {
          kind: 7,
          created_at: now,
          tags: [
            ["e", note.id],
            ["p", note.pubkey],
          ],
          content: "+",
        },
        authors[1],
      ),
    );
  }
  const threadNotes = [];
  if (options.thread) {
    const root = fixture.find((e) => e.kind === 1);
    const add = (parent, content, i, modern = false) => {
      const tags = modern
        ? [
            ["e", root.id, "", "root"],
            ["e", parent.id, "", "reply"],
          ]
        : [["e", parent.id]];
      const note = finalizeEvent(
        { kind: 1, created_at: now + i, tags, content },
        authors[i % 3],
      );
      fixture.push(note);
      threadNotes.push(note);
      return note;
    };
    const first = add(root, "Primo ramo della conversazione", 1, true);
    add(root, "Secondo ramo della conversazione", 2, true);
    const child = add(first, "Risposta al primo ramo, formato legacy", 3);
    add(child, "Un livello più profondo, sempre legacy", 4);
  }
  const requests = [];
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (
      !request
        .url()
        .startsWith(`http://localhost:${process.env.OUTKAST_E2E_PORT || 4175}`)
    )
      requests.push(request.url());
  });
  await page.route(/^https:\/\//, (route) => {
    if (
      options.avatars &&
      route.request().url().startsWith("https://avatars.example/")
    )
      return route.fulfill({
        contentType: "image/png",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: readFileSync("public/logo.png"),
      });
    return route.abort();
  });
  await page.exposeFunction("__testSign", (event) => finalizeEvent(event, key));
  await page.addInitScript(
    ({ fixture, pubkey, options }) => {
      // Profile pictures are on by default; only an explicit opt-out is stored.
      if (options.privateAvatars)
        localStorage.setItem("outkast-privacy:avatars", "false");
      window.__testPublished = [];
      window.__testSounds = 0;
      if (window.AudioContext) {
        const create = AudioContext.prototype.createOscillator;
        AudioContext.prototype.createOscillator = function () {
          window.__testSounds++;
          return create.call(this);
        };
      }
      window.__testRelayUrls = [];
      localStorage.setItem(
        "outkast-outgoing-pow:" + pubkey,
        String(options.pow ?? 8),
      );
      const events = new Map(fixture.map((event) => [event.id, event]));
      const matches = (filter, event) => {
        if (
          options.thread &&
          event.kind === 1 &&
          event.tags.some((t) => t[0] === "e") &&
          !filter["#e"] &&
          !filter.ids
        )
          return false;
        if (filter.kinds && !filter.kinds.includes(event.kind)) return false;
        if (filter.authors && !filter.authors.includes(event.pubkey))
          return false;
        if (filter.ids && !filter.ids.includes(event.id)) return false;
        if (filter.until && event.created_at > filter.until) return false;
        if (filter.since && event.created_at < filter.since) return false;
        for (const field of Object.keys(filter).filter((key) =>
          key.startsWith("#"),
        )) {
          if (
            !event.tags.some(
              (tag) =>
                tag[0] === field.slice(1) && filter[field].includes(tag[1]),
            )
          )
            return false;
        }
        return true;
      };
      const sockets = [];
      window.__testSocketClosures = [];
      window.__testRawFrames = (data) => {
        for (const socket of sockets)
          if (socket.readyState === 1) socket.onmessage?.({ data });
      };
      window.__testDeliver = (batch) => {
        for (const event of batch) events.set(event.id, event);
        for (const socket of sockets)
          for (const [id, filters] of socket.subscriptions)
            for (const event of batch)
              if (filters.some((filter) => matches(filter, event)))
                socket.onmessage?.({
                  data: JSON.stringify(["EVENT", id, event]),
                });
      };
      class Socket {
        static OPEN = 1;
        static CONNECTING = 0;
        static CLOSED = 3;
        constructor(url) {
          this.subscriptions = new Map();
          sockets.push(this);
          this.url = url;
          window.__testRelayUrls.push(url);
          this.readyState = 0;
          queueMicrotask(() => {
            this.readyState = 1;
            this.onopen?.();
          });
        }
        send(raw) {
          const [type, id, ...filters] = JSON.parse(raw);
          if (type === "COUNT") queueMicrotask(() => {
            const authors = new Set([...events.values()].filter((event) => filters.some((filter) => matches(filter, event))).map((event) => event.pubkey));
            this.onmessage?.({ data: JSON.stringify(["COUNT", id, { count: authors.size }]) });
          });
          if (type === "CLOSE") this.subscriptions.delete(id);
          if (type === "REQ") this.subscriptions.set(id, filters);
          if (type === "REQ")
            queueMicrotask(() => {
              for (const event of events.values())
                if (filters.some((filter) => matches(filter, event)))
                  this.onmessage?.({
                    data: JSON.stringify(["EVENT", id, event]),
                  });
              this.onmessage?.({ data: JSON.stringify(["EOSE", id]) });
            });
          if (type === "EVENT") {
            events.set(id.id, id);
            window.__testPublished.push(id);
            queueMicrotask(() =>
              this.onmessage?.({
                data: JSON.stringify(["OK", id.id, true, ""]),
              }),
            );
          }
        }
        close(code, reason) {
          // As in browsers: any other code throws and the socket stays open.
          if (code !== undefined && code !== 1000 && (code < 3000 || code > 4999))
            throw new DOMException("invalid close code", "InvalidAccessError");
          window.__testSocketClosures.push({ code, reason });
          this.subscriptions.clear();
          this.readyState = 3;
          this.onclose?.({
            code: code || 1000,
            reason: reason || "",
            wasClean: true,
          });
        }
      }
      window.WebSocket = Socket;
      window.nostr = {
        getPublicKey: async () => pubkey,
        signEvent: (event) => window.__testSign(event),
      };
      window.__uiAnimations = 0;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...args) {
        window.__uiAnimations++;
        return animate.apply(this, args);
      };
    },
    { fixture, pubkey, options },
  );
  await page.goto("/");
  await expect(page.locator(".note[data-note-id]")).toHaveCount(3);
  await page.evaluate(() => document.fonts.ready);
  return {
    errors,
    requests,
    pubkey,
    authors: authors.map(getPublicKey),
    threadNotes: threadNotes.map((e) => e.id),
  };
}

// Opens a destination the way a person would: the rail on wide screens (expanding "Altro" when the
// item lives there) or the Orbit sheet on phones.
export async function goTo(page, view) {
  const rail = page.locator(`.sidebar .nav[data-view="${view}"]`);
  if (await page.locator(".sidebar").isVisible()) {
    await rail.click();
    return;
  }
  const dock = page.locator(`.mobile-dock [data-go="${view}"]`);
  if (await dock.isVisible()) return dock.click();
  // Detail pages swap the Orbit trigger for a back arrow.
  if (!(await page.locator("#open-orbit").isVisible()))
    await page.locator("#header-back").click();
  await page.locator("#open-orbit").click();
  await page.locator(`#orbit-dialog [data-go="${view}"]`).click();
}
