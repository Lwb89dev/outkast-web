// The feed does not run away from the reader, and the sign-in survives reloads.
// Real clock on purpose (clock:false): the feed settles by elapsed time.
import { test, expect } from "@playwright/test";
import { finalizeEvent } from "nostr-tools";
import { richClient, FIXED_NOW } from "./visual/rich-client.js";
import { goTo } from "./helpers/client.js";

test.use({ viewport: { width: 1440, height: 700 } });

test("an hour of idle refreshes keeps the page responsive without growing the feed DOM", async ({ page }) => {
  test.setTimeout(60000);
  await page.clock.install({ time: new Date(FIXED_NOW) });
  await richClient(page, { port: "", clock: false });
  await page.clock.runFor(4500);
  const baseline = await page.locator("#feed *").count();
  const start = await page.evaluate(() => window.__visualRequests.length);
  for (let tick = 0; tick < 12; tick++) {
    await page.clock.fastForward(5 * 60 * 1000);
    await page.clock.runFor(500);
  }
  expect(await page.locator("#feed *").count()).toBeLessThanOrEqual(baseline + 100);
  const requests = await page.evaluate(() => window.__visualRequests.length);
  expect(requests - start).toBeLessThan(1500);
  await page.locator('.sidebar [data-view="discover"]').click();
  await expect(page.locator("#search-input")).toBeVisible();
  await page.locator("#search-input").fill("ancora reattivo");
  await expect(page.locator("#search-input")).toHaveValue("ancora reattivo");
});

const ids = (page) => page.locator("#feed .note[data-note-id]").evaluateAll((els) => els.map((e) => e.dataset.noteId));
const tops = (page) => page.locator("#feed .note[data-note-id]").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top + scrollY)));
const incoming = (fixture, who, text, ago = 0) =>
  finalizeEvent({ kind: 1, created_at: Math.floor(Date.now() / 1000) - ago, tags: [], content: text }, fixture.keys[who]);
const deliver = (page, events) => page.evaluate((batch) => window.__visualDeliver(batch), events);

test("Home holds still while notes arrive; the Home badge counts them; tapping Home loads them", async ({ page }) => {
  const fixture = await richClient(page, { port: "", clock: false });
  await expect(page.locator("#feed .note[data-note-id]").first()).toBeVisible();
  await page.waitForTimeout(3200); // the first screenful settles, then the list is frozen
  const before = await ids(page), geometry = await tops(page);
  expect(before.length).toBeGreaterThan(3);

  await deliver(page, [incoming(fixture, "abh3po", "Appena arrivata dal relay"), incoming(fixture, "sofia", "Seconda arrivata", 2)]);
  await expect(page.locator("#feed-new")).toBeVisible();
  await expect(page.locator("#feed-new")).toContainText("2");
  await expect(page.locator("#home-badge")).toHaveText("2");
  await page.waitForTimeout(900); // time for any (unwanted) redraw
  expect(await ids(page)).toEqual(before);
  expect(await tops(page)).toEqual(geometry);

  // The badge keeps counting while the person is somewhere else.
  await goTo(page, "notifications");
  await deliver(page, [incoming(fixture, "marco", "Terza, mentre ero altrove", 3)]);
  await expect(page.locator("#home-badge")).toHaveText("3", { timeout: 6000 });

  await goTo(page, "global");
  await expect(page.locator("#feed")).toContainText("Appena arrivata dal relay");
  await expect(page.locator("#feed")).toContainText("Terza, mentre ero altrove");
  await expect(page.locator("#feed-new")).toBeHidden();
  await expect(page.locator("#home-badge")).toHaveText("");
});

test("the pill loads the new notes without leaving the page", async ({ page }) => {
  const fixture = await richClient(page, { port: "", clock: false });
  await expect(page.locator("#feed .note[data-note-id]").first()).toBeVisible();
  await page.waitForTimeout(3200);
  await deliver(page, [incoming(fixture, "contra", "Dal pulsante, non dal rail")]);
  await page.locator("#feed-new").click();
  await expect(page.locator("#feed")).toContainText("Dal pulsante, non dal rail");
  await expect(page.locator("#feed-new")).toBeHidden();
  await expect(page.locator("#home-badge")).toHaveText("");
});

// "Per te" is ranked by score, so ranking alone would bury a fresh arrival among older, popular notes and the
// click would seem to do nothing. What the pill counted must come out in front, the rest staying put.
test("the pill and the Home button put the arrivals first, even where the ranking would bury them", async ({ page }) => {
  const fixture = await richClient(page, { port: "", clock: false });
  await expect(page.locator("#feed .note[data-note-id]").first()).toBeVisible();
  await page.waitForTimeout(3200);
  const before = await ids(page);

  // Two hours old: it counts as new (it is newer than the oldest note on screen) but ranks well below the popular ones.
  await deliver(page, [incoming(fixture, "contra", "ARRIVATA-PILL", 7200)]);
  await expect(page.locator("#feed-new")).toBeVisible();
  await page.locator("#feed-new").click();
  await expect(page.locator("#feed .note[data-note-id]").first()).toContainText("ARRIVATA-PILL");
  const afterPill = await ids(page);
  expect(afterPill.slice(1)).toEqual(before.slice(0, afterPill.length - 1)); // everything else exactly as it was
  await expect(page.locator("#feed-new")).toBeHidden();

  // Same through Home while already on Home, from a scrolled position: the new note leads and the page is at the top.
  await deliver(page, [incoming(fixture, "marco", "ARRIVATA-HOME", 5400)]);
  await expect(page.locator("#home-badge")).toHaveText("1");
  await page.evaluate(() => window.scrollTo(0, 500));
  await page.locator('.sidebar .nav[data-view="global"]').click();
  await expect(page.locator("#feed .note[data-note-id]").first()).toContainText("ARRIVATA-HOME");
  await expect.poll(() => page.evaluate(() => Math.round(scrollY))).toBe(0);
  await expect(page.locator("#home-badge")).toHaveText("");
  expect((await ids(page)).slice(1, afterPill.length + 1)).toEqual(afterPill);
});

test("going back keeps the list as it was; the person's own note is never held back", async ({ page }) => {
  const fixture = await richClient(page, { port: "", clock: false });
  await expect(page.locator("#feed .note[data-note-id]").first()).toBeVisible();
  await page.waitForTimeout(3200);
  const before = await ids(page);
  await deliver(page, [incoming(fixture, "giulia", "Arrivata mentre leggevo un thread")]);
  await page.locator("#feed .note[data-note-id]").first().click(); // opens the thread
  await expect(page).toHaveURL(/#\/thread\//);
  await page.goBack();
  await expect(page.locator("#feed .note[data-note-id]").first()).toBeVisible();
  expect(await ids(page)).toEqual(before);
  await expect(page.locator("#feed-new")).toBeVisible();

  await page.locator("#note").fill("La mia nota non aspetta nessuno");
  await page.locator("#publish").click();
  await expect(page.locator("#feed .note").first()).toContainText("La mia nota non aspetta nessuno");
  await expect(page.locator("#feed")).not.toContainText("Arrivata mentre leggevo un thread");
});

test("the sign-in survives reloads and is forgotten only on an explicit sign-out", async ({ page }) => {
  await richClient(page, { port: "", clock: false });
  await expect(page.locator("#account-status")).toHaveText("Connesso");
  const stored = await page.evaluate(() => localStorage.getItem("outkast-session-v1"));
  expect(JSON.parse(stored)).toMatchObject({ v: 1, kind: "nip07" });
  expect(stored).not.toMatch(/nsec|secret/);

  for (let i = 0; i < 2; i++) {
    await page.reload();
    await expect(page.locator("#account-status")).toHaveText("Connesso", { timeout: 8000 });
    await expect(page.locator("#login")).toContainText("Nadia Vega");
  }
  // Navigating around and replying does not drop it either.
  await goTo(page, "notifications");
  await goTo(page, "global");
  await expect(page.locator("#account-status")).toHaveText("Connesso");

  await page.locator("#login").click(); // the account menu...
  await page.locator("[data-account-logout]").click(); // ...and its logout
  await expect(page.locator("#account-status")).toHaveText("Non connesso");
  expect(await page.evaluate(() => localStorage.getItem("outkast-session-v1"))).toBeNull();
  await page.reload();
  await page.waitForTimeout(1200);
  await expect(page.locator("#account-status")).toHaveText("Non connesso");
});

test("a different extension account is not silently taken over", async ({ page }) => {
  await richClient(page, { port: "", clock: false });
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem("outkast-session-v1"));
    saved.identity = "f".repeat(64); // as if another account had been signed in before
    localStorage.setItem("outkast-session-v1", JSON.stringify(saved));
  });
  await page.reload();
  await expect(page.locator("#toast")).toContainText(/account dell’estensione è cambiato/, { timeout: 8000 });
  await expect(page.locator("#account-status")).toHaveText("Non connesso");
  expect(await page.evaluate(() => localStorage.getItem("outkast-session-v1"))).toBeNull();
});

test("scrolling down loads older notes automatically with no load-more button", async ({ page }) => {
  const fixture = await richClient(page, { port: "", clock: false });
  await expect(page.locator("#feed .note[data-note-id]").first()).toBeVisible();
  await expect(page.locator(".load-more")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /carica altre note/i })).toHaveCount(0);
  // Seed 60 older notes on the mock relay (strictly older than the initial screenful).
  const base = Math.floor(Date.now() / 1000) - 86400 * 30;
  const history = Array.from({ length: 60 }, (_, i) =>
    finalizeEvent(
      { kind: 1, created_at: base - i * 60, tags: [], content: `STORICO-SCROLL-${i}` },
      fixture.keys.sofia,
    ),
  );
  await deliver(page, history);
  await page.waitForTimeout(3200);
  const initialCount = await page.locator("#feed .note[data-note-id]").count();
  expect(initialCount).toBe(40);
  await expect(page.locator(".load-more")).toHaveCount(0);
  // Scroll to the bottom: older notes load automatically without clicking any button.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.locator("#feed .note[data-note-id]").count(), { timeout: 8000 }).toBeGreaterThan(40);
  await expect(page.locator("#feed")).toContainText("STORICO-SCROLL-");
  await expect(page.locator(".load-more")).toHaveCount(0);
});

test("signed-in Home opens on Seguiti in the expected tab order with a Seguiti dropdown for notes/replies", async ({ page }) => {
  const fixture = await richClient(page, { port: "", clock: false, authorReplies: true });
  await expect(page.locator("#feed .note[data-note-id]").first()).toBeVisible();
  const labels = await page.locator(".feed-tabs [data-feed-mode]").allInnerTexts();
  expect(labels).toEqual(["Seguiti", "Per te", "Web of Trust", "Tendenze", "Long-form"]);
  await expect(page.locator('[data-feed-mode="following"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#feed-scope")).toHaveCount(0);
  // Deliver a reply from someone Nadia follows: hidden in "Solo note", shown in "Note e risposte".
  const replyEvent = finalizeEvent(
    {
      kind: 1,
      created_at: Math.floor(Date.now() / 1000) - 5,
      tags: [["e", fixture.notes.long.id, "", "root"], ["p", fixture.pub.sofia]],
      content: "RISPOSTA-SEGUITI-TOGGLE",
    },
    fixture.keys.marco,
  );
  await deliver(page, [replyEvent]);
  await expect(page.locator("#feed")).not.toContainText("RISPOSTA-SEGUITI-TOGGLE");
  await page.locator('#header-tabs [data-feed-mode="following"]').click();
  await expect(page.locator('.following-menu [data-following-replies="false"]')).toHaveAttribute("aria-checked", "true");
  await page.locator('.following-menu [data-following-replies="true"]').click();
  await expect(page.locator(".following-menu")).toHaveCount(0);
  await expect(page.locator("#feed")).toContainText("RISPOSTA-SEGUITI-TOGGLE");
  await page.locator('#header-tabs [data-feed-mode="following"]').click();
  await expect(page.locator('.following-menu [data-following-replies="true"]')).toHaveAttribute("aria-checked", "true");
  await page.locator('.following-menu [data-following-replies="false"]').click();
  await expect(page.locator("#feed")).not.toContainText("RISPOSTA-SEGUITI-TOGGLE");
});
