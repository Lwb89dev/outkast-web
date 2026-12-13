import { test, expect } from "@playwright/test";
import { richClient } from "./visual/rich-client.js";

test.use({ viewport: { width: 1440, height: 900 } });
const NPUB = /npub1[023456789acdefghjklmnpqrstuvwxyz]{20,}|\b[a-f0-9]{64}\b/;

// The test extension holds two accounts, like an extension where the person can pick one: `__extension` says which.
async function twoAccountExtension(page, contra) {
  await page.evaluate((contraKey) => {
    const original = window.nostr;
    window.__extension = "nadia";
    window.nostr = { ...original, getPublicKey: async () => (window.__extension === "contra" ? contraKey : original.getPublicKey()) };
  }, contra);
}
const accounts = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("outkast-accounts-v1") || "[]").map((a) => a.identity));
const active = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("outkast-session-v1") || "null")?.identity || null);
const menu = (page) => page.locator(".account-menu");
async function openMenu(page) {
  await page.locator("#login").click();
  await expect(menu(page)).toBeVisible();
}
async function addExtensionAccount(page) {
  await openMenu(page);
  await menu(page).locator("[data-account-add]").click();
  await page.locator("#choose-extension").click();
}

test("the signed-in button opens an account menu with add account and logout instead of logging out at once", async ({ page }) => {
  const fixture = await richClient(page, { port: "" });
  await twoAccountExtension(page, fixture.pub.contra);
  await page.locator("#login").click();
  await expect(menu(page)).toBeVisible();
  await expect(page.locator("#login")).toHaveAttribute("aria-expanded", "true");
  await expect(menu(page).locator("[data-account]")).toHaveCount(1);
  await expect(menu(page).locator("[data-account]")).toContainText("Nadia Vega");
  await expect(menu(page).locator('[aria-checked="true"]')).toContainText("Nadia Vega");
  await expect(menu(page).locator("[data-account-add]")).toBeVisible();
  await expect(menu(page).locator("[data-account-logout]")).toBeVisible();
  await expect(page.locator("#account-status")).toHaveText("Connesso"); // still signed in
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);
  await expect(page.locator("#login")).toBeFocused();
  await expect(page.locator("#login")).toHaveAttribute("aria-expanded", "false");
  // Clicking outside closes it too.
  await openMenu(page);
  await page.locator("#page-title").click();
  await expect(menu(page)).toHaveCount(0);
});

test("accounts can be added without logging out, switched from the same button, removed, and the rest stay signed in", async ({ page }) => {
  const fixture = await richClient(page, { port: "" });
  await twoAccountExtension(page, fixture.pub.contra);
  const nadia = fixture.pub.nadia, contra = fixture.pub.contra;

  // Add the second account while the extension is on it. The first one stays signed in.
  await page.evaluate(() => { window.__extension = "contra"; });
  await addExtensionAccount(page);
  await expect(page.locator("#toast")).toContainText("Account aggiunto");
  await expect(page.locator("#login")).toContainText("Contra");
  expect(await accounts(page)).toEqual([nadia, contra]);
  expect(await active(page)).toBe(contra);

  // The menu lists both with their names (and a picture slot), never a key.
  await openMenu(page);
  await expect(menu(page).locator("[data-account]")).toHaveCount(2);
  await expect(menu(page).locator('[data-account]').nth(0)).toContainText("Nadia Vega");
  await expect(menu(page).locator('[data-account]').nth(1)).toContainText("Contra");
  await expect(menu(page).locator('[aria-checked="true"]')).toContainText("Contra");
  await expect(menu(page).locator(".account-pick .avatar")).toHaveCount(2);
  expect(await menu(page).innerText()).not.toMatch(NPUB);

  // Switching to an extension account the extension is not on says so and changes nothing.
  await menu(page).locator(`[data-account="${nadia}"]`).click();
  await expect(page.locator("#toast")).toContainText("L’estensione usa un altro account");
  await expect(page.locator("#login")).toContainText("Contra");
  expect(await active(page)).toBe(contra);

  // Once the extension is on it, switching works from the same button.
  await page.evaluate(() => { window.__extension = "nadia"; });
  await openMenu(page);
  await menu(page).locator(`[data-account="${nadia}"]`).click();
  await expect(page.locator("#login")).toContainText("Nadia Vega");
  await expect(page.locator("#account-name")).toHaveText("Nadia Vega");
  expect(await active(page)).toBe(nadia);
  expect(await accounts(page)).toEqual([nadia, contra]);

  // Removing an account that is not the active one forgets it here only.
  await openMenu(page);
  await expect(menu(page).locator(`[data-account-remove="${nadia}"]`)).toHaveCount(0); // never for the active one
  await menu(page).locator(`[data-account-remove="${contra}"]`).click();
  await expect(menu(page).locator("[data-account]")).toHaveCount(1);
  expect(await accounts(page)).toEqual([nadia]);
  expect(await active(page)).toBe(nadia);
  await expect(page.locator("#account-status")).toHaveText("Connesso");
});

test("logging out leaves only the active account and falls back to another one that stays signed in", async ({ page }) => {
  const fixture = await richClient(page, { port: "" });
  await twoAccountExtension(page, fixture.pub.contra);
  const nadia = fixture.pub.nadia, contra = fixture.pub.contra;
  await page.evaluate(() => { window.__extension = "contra"; });
  await addExtensionAccount(page);
  await expect(page.locator("#login")).toContainText("Contra");

  await page.evaluate(() => { window.__extension = "nadia"; });
  await openMenu(page);
  await menu(page).locator("[data-account-logout]").click();
  await expect(page.locator("#toast")).toContainText("Sessione disconnessa");
  await expect(page.locator("#login")).toContainText("Nadia Vega");
  expect(await accounts(page)).toEqual([nadia]);
  expect(await active(page)).toBe(nadia);

  // The last account: logging out makes the person a guest, and a reload does not bring anything back.
  await openMenu(page);
  await menu(page).locator("[data-account-logout]").click();
  await expect(page.locator("#account-status")).toHaveText("Non connesso");
  await expect(page.locator("#login")).toHaveText("Connetti");
  expect(await accounts(page)).toEqual([]);
  expect(await active(page)).toBeNull();
  await page.reload();
  await page.waitForTimeout(1200);
  await expect(page.locator("#account-status")).toHaveText("Non connesso");
  expect(contra).not.toBe(nadia);
});

test("each account keeps its own draft: switching never shows one account's text to another", async ({ page }) => {
  const fixture = await richClient(page, { port: "" });
  await twoAccountExtension(page, fixture.pub.contra);
  await page.locator("#note").fill("bozza di Nadia");
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.__extension = "contra"; });
  await addExtensionAccount(page);
  await expect(page.locator("#login")).toContainText("Contra");
  await expect(page.locator("#note")).toHaveValue("");
  await page.locator("#note").fill("bozza di Contra");
  await page.waitForTimeout(400);

  await page.evaluate(() => { window.__extension = "nadia"; });
  await openMenu(page);
  await menu(page).locator(`[data-account="${fixture.pub.nadia}"]`).click();
  await expect(page.locator("#login")).toContainText("Nadia Vega");
  await expect(page.locator("#note")).toHaveValue("bozza di Nadia");
});

test("after a reload the extension must still be on the active account; if not, nobody is taken over and nobody is forgotten", async ({ page }) => {
  const fixture = await richClient(page, { port: "" });
  await twoAccountExtension(page, fixture.pub.contra);
  await page.evaluate(() => { window.__extension = "contra"; });
  await addExtensionAccount(page);
  await expect(page.locator("#login")).toContainText("Contra");
  const before = await accounts(page);
  expect(before).toEqual([fixture.pub.nadia, fixture.pub.contra]);
  await page.reload(); // the extension stub starts on its first account again, while Contra was the active one
  await expect(page.locator("#toast")).toContainText(/account dell’estensione è cambiato/, { timeout: 8000 });
  await expect(page.locator("#account-status")).toHaveText("Non connesso");
  expect(await active(page)).toBeNull();
  expect(await accounts(page)).toEqual(before);
  // Connecting again picks up the extension's account and brings both back into the menu.
  await page.locator("#login").click();
  await expect(page.locator("#login")).toContainText("Nadia Vega");
  await openMenu(page);
  await expect(menu(page).locator("[data-account]")).toHaveCount(2);
});

test("a reload resumes the account that was active when the extension is still on it", async ({ page }) => {
  const fixture = await richClient(page, { port: "" });
  await twoAccountExtension(page, fixture.pub.contra);
  await page.evaluate(() => { window.__extension = "contra"; });
  await addExtensionAccount(page);
  await expect(page.locator("#login")).toContainText("Contra");
  // An extension that remembers its choice: the account is still Contra after the reload.
  await page.addInitScript((contraKey) => {
    const wait = setInterval(() => {
      if (!window.nostr) return;
      clearInterval(wait);
      const original = window.nostr;
      window.nostr = { ...original, getPublicKey: async () => contraKey };
    }, 1);
  }, fixture.pub.contra);
  await page.reload();
  await expect(page.locator("#account-status")).toHaveText("Connesso", { timeout: 8000 });
  await expect(page.locator("#login")).toContainText("Contra");
  expect(await accounts(page)).toEqual([fixture.pub.nadia, fixture.pub.contra]);
});
