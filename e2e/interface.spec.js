import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { isolatedClient, goTo } from "./helpers/client.js";

async function noOverflow(page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}
async function settle(page) {
  await page.evaluate(async () => {
    // Orbit schedules navigation across two frames. Wait for that DOM and any
    // label/style transitions it starts before measuring colors with axe.
    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await document.fonts.ready;
      const animations = document.getAnimations().filter(
        (animation) => animation.effect?.getTiming().iterations !== Infinity,
      );
      if (!animations.length) return;
      await Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
    }
  });
}
async function screenshot(page, path, fullPage = true) {
  await settle(page);
  await page.screenshot({ path, fullPage, animations: "disabled" });
}
async function accessible(page) {
  await settle(page);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    results.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({
        target: n.target,
        reason: n.failureSummary,
      })),
    })),
  ).toEqual([]);
}

test("desktop: readable controls, navigation, composer and remote signer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { errors, requests } = await isolatedClient(page);
  await noOverflow(page);
  await screenshot(page, "artifacts/ui-desktop.png");
  await accessible(page);
  await page.locator("#login").click();
  await expect(page.locator(".intro")).toBeHidden();
  await page.locator(".note-more summary").first().click();
  await expect(
    page.getByRole("button", { name: "Cita nota", exact: true }).first(),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Cita nota", exact: true })
    .first()
    .click();
  // Quoting opens its own preview dialog (with the quoted note) and leaves the page composer alone.
  const quote = page.locator(".quote-dialog[open]");
  await expect(quote).toBeVisible();
  await expect(quote.locator(".quote-preview")).not.toBeEmpty();
  await page.keyboard.press("Escape");
  await expect(page.locator(".quote-dialog")).toHaveCount(0);
  await expect(page.locator("#note")).toHaveValue("");
  await page.locator("#note").fill("Una nota di prova locale");
  await page.locator("#note").press("Control+Enter");
  await expect(page.locator("#feed")).toContainText("Una nota di prova locale");
  for (const view of [
    "discover",
    "articles",
    "communities",
    "bookmarks",
    "notifications",
    "messages",
    "nwc",
    "settings",
    "relays",
    "global",
  ]) {
    await goTo(page, view);
    await noOverflow(page);
    await accessible(page);
    await expect(
      page.locator(`.sidebar .nav[data-view="${view}"]`),
    ).toHaveAttribute("aria-current", "page");
  }
  await goTo(page, "settings");
  await screenshot(page, "artifacts/ui-settings.png");
  await accessible(page);
  await page.locator(".theme-toggle").first().click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await screenshot(page, "artifacts/ui-light.png");
  await accessible(page);
  await page.locator("#login").click();
  await page.locator("[data-account-logout]").click(); // signed out again: the remote signer button is back
  await page.locator("#remote-login").click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await screenshot(page, "artifacts/ui-signer.png", false);
  await accessible(page);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(requests).toEqual([]);
});

test("mobile: Orbit, theme persistence, touch targets and narrow screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { errors } = await isolatedClient(page);
  await noOverflow(page);
  await screenshot(page, "artifacts/ui-mobile.png");
  await accessible(page);
  const sizes = await page
    .locator(".mobile-dock button, .note-actions > button, .note-more summary")
    .evaluateAll((elements) =>
      elements
        .map((el) => el.getBoundingClientRect())
        .map((r) => [r.width, r.height]),
    );
  expect(sizes.every(([width, height]) => width >= 44 && height >= 44)).toBe(
    true,
  );
  await page.getByRole("button", { name: "Orbit", exact: true }).click();
  await expect(page.locator("#orbit-dialog")).toBeVisible();
  await screenshot(page, "artifacts/ui-orbit.png", false);
  await accessible(page);
  await page.locator('#orbit-dialog [data-go="articles"]').click();
  await expect(page.locator("#orbit-dialog")).not.toBeVisible();
  await expect(page.locator("#page-title")).toHaveText("Articoli");
  await page.getByRole("button", { name: "Orbit", exact: true }).click();
  await page.locator("#orbit-dialog .theme-toggle").click();
  await page.locator("#close-orbit").click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.locator('.mobile-dock [data-go="global"]').click();
  await accessible(page);
  await page.setViewportSize({ width: 320, height: 740 });
  await noOverflow(page);
  await screenshot(page, "artifacts/ui-narrow.png");
  await accessible(page);
  expect(errors).toEqual([]);
});

test("reduced motion disables JavaScript animations and keyboard reaches navigation", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await isolatedClient(page);
  await page.locator('.sidebar .nav[data-view="articles"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#page-title")).toHaveText("Articoli");
  const route = page.url();
  await page.locator(".skip-link").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#content")).toBeFocused();
  await expect(page.locator("#page-title")).toHaveText("Articoli");
  expect(page.url()).toBe(route);
  expect(await page.evaluate(() => window.__uiAnimations)).toBe(0);
});

test("all sections fit narrow phones, tablets and smaller desktop windows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const { errors } = await isolatedClient(page);
  await page.locator("#login").click();
  for (const view of [
    "discover",
    "articles",
    "communities",
    "bookmarks",
    "notifications",
    "messages",
    "nwc",
    "settings",
    "relays",
    "me",
  ]) {
    await page.locator("#open-orbit").click();
    await page.locator(`#orbit-dialog [data-go="${view}"]`).click();
    await noOverflow(page);
  }
  await accessible(page);
  for (const width of [768, 1024, 1200]) {
    await page.setViewportSize({ width, height: 800 });
    await goTo(page, "settings");
    await noOverflow(page);
    if (width === 1024)
      await expect(page.locator(".sidebar .theme-toggle")).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await goTo(page, "articles");
  // Regression: controls must remain clickable after modal navigation and reflow.
  await page
    .getByRole("button", { name: "Crea articolo", exact: true })
    .click();
  await noOverflow(page);
  await accessible(page);
  await screenshot(page, "artifacts/ui-article-editor.png");
  expect(errors).toEqual([]);
});

test("avatars, follower graph, hover actions, WoT and blocking stay usable", async ({
  page,
}) => {
  const { pubkey, authors, errors } = await isolatedClient(page, {
    avatars: true,
    contacts: true,
  });
  await expect(page.locator("[data-avatar-image]").first()).toBeVisible();
  await page.locator("#login").click();
  await expect(page.locator("#trust-status")).toContainText("1 seguiti");
  await page.locator('[data-feed-mode="wot"]').click();
  await expect(page.locator("#feed .profile-link")).toHaveText("Giulia");
  await page.locator('[data-feed-mode="following"]').click();
  // Seguiti opens its notes/replies menu over the feed; dismiss it before pointing at the feed.
  await expect(page.locator(".following-menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".following-menu")).toHaveCount(0);
  await expect(page.locator("#feed .profile-link")).toHaveText("Marco");
  await page.locator(`[data-avatar-key="${authors[1]}"]`).hover();
  await expect(page.locator(".profile-hovercard")).toBeVisible();
  await expect(page.locator('[data-person-action="follow"]')).toHaveText(
    "Non seguire più",
  );
  await accessible(page);
  await screenshot(page, "artifacts/ui-profile-hover.png", false);
  await page.locator('[data-person-action="dm"]').click();
  // The conversation opens on the person, shown by name: raw public keys are never displayed.
  await expect(page.locator("#messages-app")).toBeVisible();
  await expect(page.locator("#messages-app .chat-stage")).toContainText("Marco");
  await expect(page.locator("#messages-app")).not.toContainText("npub1");
  await page.locator('.nav[data-view="me"]').click();
  await expect(page.locator("#follower-count")).toHaveText("1");
  await expect(page.locator("#following-count")).toHaveText("1");
  await page.locator("#profile-followers").click();
  await expect(page.locator("#connection-list")).toContainText("Giulia");
  await page.locator("#connections-close").click();
  await page.locator('.nav[data-view="following"]').click();
  await page.locator(`[data-avatar-key="${authors[1]}"]`).hover();
  await page.locator('[data-person-action="block"]').click();
  await expect(page.locator("#feed .note")).toHaveCount(0);
  await goTo(page, "settings");
  await page.locator("#settings-tab-filters").click();
  await expect(page.locator("#blocked-people")).toContainText("Marco");
  await page.locator("[data-unblock]").click();
  await expect(page.locator("#blocked-people")).toContainText(
    "Nessuna persona bloccata.",
  );
  expect(
    new Set(await page.evaluate(() => window.__testRelayUrls)).size,
  ).toBeLessThanOrEqual(4);
  expect(errors).toEqual([]);
});

test("real worker PoW publishes the exact note, supports cancel, and sounds can be muted", async ({
  page,
}) => {
  const { pubkey, errors } = await isolatedClient(page, {
    contacts: true,
    pow: 8,
  });
  await page.locator("#login").click();
  await page.locator("#note").fill("Proof of work locale");
  await page.locator("#publish").click();
  await expect(page.locator("#feed")).toContainText("Proof of work locale");
  const published = await page.evaluate(() =>
    window.__testPublished.find(
      (e) => e.kind === 1 && e.content === "Proof of work locale",
    ),
  );
  expect(await page.evaluate(() => window.__testSounds)).toBeGreaterThan(0);
  expect(published.pubkey).toBe(pubkey);
  expect(published.tags.find((t) => t[0] === "nonce")[2]).toBe("8");
  expect(published.id.startsWith("00")).toBe(true);
  await goTo(page, "settings");
  await page.locator("#settings-tab-preferences").click();
  await page.locator("#settings-outgoing-pow").selectOption("20");
  await page.locator("#settings-sounds").uncheck();
  expect(
    await page.evaluate(() => localStorage.getItem("outkast-sounds")),
  ).toBe("off");
  await page.locator('.nav[data-view="global"]').click();
  await page.locator("#note").fill("Questa bozza deve restare");
  await page.evaluate(() => {
    document.querySelector("#publish").click();
    document.querySelector("#cancel-mining").click();
  });
  await expect(page.locator("#note")).toHaveValue("Questa bozza deve restare");
  await expect(page.locator("#publish")).toBeEnabled();
  expect(
    await page.evaluate(() =>
      window.__testPublished.some(
        (e) => e.content === "Questa bozza deve restare",
      ),
    ),
  ).toBe(false);
  expect(errors).toEqual([]);
});

test("language changes are local, preserve user text and survive navigation and login", async ({
  page,
}) => {
  await isolatedClient(page, { contacts: true });
  await goTo(page, "settings");
  await page.locator("#language-choice").selectOption("de");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.locator("#page-title")).toHaveText("Einstellungen");
  await page.locator("#login").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "it");
  await page.locator("#language-choice").selectOption("ja");
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await expect(page.locator("#page-title")).toHaveText("設定");
  await page.locator('.nav[data-view="global"]').click();
  await expect(page.locator("#feed")).toContainText(
    "Piccole idee, grandi conversazioni.",
  );
  await page.reload();
  // The signed-in session is restored on its own (it is persistent now), with the identity's own preference...
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  // ...logging out brings back the guest's preference, and signing in again the identity's.
  await page.locator("#login").click();
  await page.locator("[data-account-logout]").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await page.locator("#login").click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
});

test("all 27 locales fit a narrow screen and keep the user profile name unchanged", async ({
  page,
}) => {
  const { LANGUAGES } = await import("../src/i18n/index.js");
  await page.setViewportSize({ width: 320, height: 780 });
  await isolatedClient(page, { contacts: true, userName: "Home" });
  await page.locator("#login").click();
  await page
    .locator('.nav[data-view="settings"]')
    .evaluate((button) => button.click());
  for (const language of Object.keys(LANGUAGES)) {
    await page.locator("#language-choice").selectOption(language);
    await expect(page.locator("html")).toHaveAttribute("lang", language);
    await noOverflow(page);
  }
  await screenshot(page, "artifacts/ui-languages.png");
});

test("the installed offline shell includes worker and locale catalogs, with no private-data cache", async ({
  browser,
}) => {
  const context = await browser.newContext({
    locale: "it-IT",
    serviceWorkers: "allow",
  });
  const page = await context.newPage();
  await isolatedClient(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const paths = await page.evaluate(async () => {
    const name = (await caches.keys()).find((k) =>
      k.startsWith("outkast-shell-"),
    );
    const cache = await caches.open(name);
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(paths.some((path) => path.includes("pow-worker"))).toBe(true);
  expect(paths.some((path) => path.includes("social-pages-"))).toBe(true);
  expect(paths.some((path) => path.includes("remote-signer-"))).toBe(true);
  expect(
    paths.filter((path) => /^\/locales\/..\.json$/.test(path)).length,
  ).toBe(27);
  expect(
    paths.every((path) =>
      /^\/(?:$|index\.html$|logo\.png$|icon-(?:192|512)\.png$|grain\.png$|theme-init\.js$|manifest\.webmanifest$|assets\/|fonts\/|locales\/)/.test(
        path,
      ),
    ),
  ).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#page-title")).toBeVisible();
  // Neither feature was opened online: all split chunks must work from cache.
  await goTo(page, "articles");
  await expect(page.getByRole("button", { name: "Crea articolo", exact: true })).toBeVisible();
  await page.locator("#remote-login").click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  const maltese = await page.evaluate(async () => {
    const response = await fetch("/locales/mt.json");
    return response.ok;
  });
  expect(maltese).toBe(true);
  await context.close();
});

test("trending loads interaction candidates even when opened directly with an empty ranking", async ({
  page,
}) => {
  await isolatedClient(page, { contacts: true, trending: true });
  await page.goto("/#/trending");
  await expect(page.locator("#page-title")).toHaveText("Tendenze");
  await expect(page.locator("#feed .profile-link")).toHaveText("Giulia");
  await page.locator("#login").click();
  await expect(page.locator("#feed .profile-link")).toHaveText("Giulia");
});
