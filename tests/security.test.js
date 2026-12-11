import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { generateSecretKey, getPublicKey, finalizeEvent } from "nostr-tools";
import { renderText } from "../src/lib/content.js";
import { renderMarkdown } from "../src/lib/markdown.js";
import { safeWebUrl } from "../src/lib/safe-url.js";
import { guardSigner } from "../src/services/signer.js";
import { parseBunker } from "../src/services/remote-signer.js";

test("Primal #253 payload stays inert in notes and Markdown, including disguised schemes", () => {
  const payload = JSON.parse(
    readFileSync("tests/fixtures/primal-253.json", "utf8"),
  ).content;
  const dom = new JSDOM('<div id="root"></div>', {
    runScripts: "outside-only",
    url: "https://outkast.example",
  });
  let calls = 0;
  dom.window.fetch = () => {
    calls++;
    throw new Error("must not fetch");
  };
  dom.window.nostr = {
    signEvent: () => {
      calls++;
      throw new Error("must not sign");
    },
  };
  const root = dom.window.document.querySelector("#root");
  for (const html of [
    renderText(payload),
    renderMarkdown(
      payload +
        '\n\n[trap](javascript:alert(1))\n\n<img src=x onerror=alert(1)>\n\n<iframe src="https://player.twitch.tv/abc"></iframe>',
      dom.window,
    ),
  ]) {
    root.innerHTML = html;
    assert.equal(
      root.querySelectorAll("script,iframe,img,object,embed,svg,form").length,
      0,
    );
    for (const node of root.querySelectorAll("*"))
      for (const attr of node.attributes)
        assert.ok(!attr.name.startsWith("on"));
    for (const link of root.querySelectorAll("a"))
      assert.ok(["https:", "http:"].includes(new URL(link.href).protocol));
  }
  assert.equal(calls, 0);
  dom.window.close();
});
test("URL policy validates the whole value, not a trailing legitimate URL", () => {
  for (const value of [
    "javascript:alert(1)//https://player.twitch.tv/a",
    "data:text/html,test",
    "//evil.example",
    "https://good.example\n",
    "https://user:pass@good.example",
    "file:///tmp/test",
  ])
    assert.equal(safeWebUrl(value), null);
  assert.equal(
    safeWebUrl("https://good.example/path"),
    "https://good.example/path",
  );
});
test("signer gateway rejects valid signatures over modified events and stale sessions", async () => {
  const key = generateSecretKey(),
    identity = getPublicKey(key),
    template = {
      kind: 1,
      pubkey: identity,
      created_at: 100,
      tags: [],
      content: "intended",
    };
  const changed = guardSigner(
    {
      signEvent: async (e) => finalizeEvent({ ...e, content: "modified" }, key),
    },
    identity,
    () => true,
  );
  await assert.rejects(changed.signEvent(template), /diverso/);
  let release,
    current = true;
  const signed = new Promise((resolve) => (release = resolve));
  const stale = guardSigner(
    { signEvent: () => signed },
    identity,
    () => current,
  );
  const pending = stale.signEvent(template);
  current = false;
  release(finalizeEvent({ ...template }, key));
  await assert.rejects(pending, /Sessione cambiata/);
});
test("remote login refuses nsec and production CSP disallows executable embeds and eval", () => {
  assert.throws(() => parseBunker("nsec1anything"));
  assert.throws(() => parseBunker("javascript:alert(1)"));
  const html = readFileSync("dist/index.html", "utf8");
  const dom = new JSDOM(html);
  const policy = dom.window.document.querySelector(
    '[http-equiv="Content-Security-Policy"]',
  ).content;
  assert.ok(policy.includes("script-src 'self'"));
  assert.ok(policy.includes("frame-src 'none'"));
  assert.ok(!policy.includes("unsafe-eval"));
  assert.ok(!policy.includes("unsafe-inline"));
  dom.window.close();
});
