import { test } from "node:test";
import assert from "node:assert/strict";
import { createLazySocialPages } from "../src/app/lazy-social-pages.js";

function fixture() {
  let resolve;
  const calls = [];
  const instance = {
    open: (...args) => calls.push(args),
    stop: () => calls.push("stop"),
    resetIdentity: () => calls.push("reset"),
    refresh: () => calls.push("refresh"),
  };
  const module = { createSocialPages: () => instance };
  let loads = 0;
  const page = createLazySocialPages({}, {
    load: () => {
      loads++;
      return new Promise((done) => { resolve = () => done(module); });
    },
  });
  return { page, calls, finish: () => resolve(), loads: () => loads };
}

test("lazy social pages download once and only mount the latest navigation", async () => {
  const { page, calls, finish, loads } = fixture();
  assert.equal(loads(), 0);
  const first = page.open("articles");
  const latest = page.open("community", "chosen");
  finish();
  await Promise.all([first, latest]);
  assert.equal(loads(), 1);
  assert.deepEqual(calls, [["community", "chosen"]]);
  await page.open("polls");
  assert.equal(loads(), 1);
  page.refresh();
  page.resetIdentity();
  page.stop();
  assert.deepEqual(calls.slice(1), [["polls", ""], "refresh", "reset", "stop"]);
});

test("leaving a lazy page or changing identity cancels a pending mount", async () => {
  for (const cancel of ["stop", "resetIdentity"]) {
    const { page, calls, finish } = fixture();
    const opening = page.open("article", "old-account");
    page[cancel]();
    finish();
    await opening;
    assert.deepEqual(calls, []);
    await page.open("articles");
    assert.deepEqual(calls, [["articles", ""]]);
  }
});

test("a failed lazy import reports its error and allows retry", async () => {
  let attempts = 0;
  const errors = [], calls = [];
  const page = createLazySocialPages({}, {
    load: async () => {
      if (++attempts === 1) throw new Error("offline");
      return { createSocialPages: () => ({ open: (...args) => calls.push(args) }) };
    },
    onError: (error) => errors.push(error.message),
  });
  await page.open("articles");
  assert.deepEqual(errors, ["offline"]);
  await page.open("articles");
  assert.deepEqual(calls, [["articles", ""]]);
});

test("options for the page (the composer text for the article editor) reach it, and only when there are some", async () => {
  const { page, calls, finish } = fixture();
  const opening = page.open("articles", "", { compose: "testo del composer" });
  finish();
  await opening;
  await page.open("articles");
  assert.deepEqual(calls, [["articles", "", { compose: "testo del composer" }], ["articles", ""]]);
});
