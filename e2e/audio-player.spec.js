import { test, expect } from "@playwright/test";
import { richClient } from "./visual/rich-client.js";

test.use({ viewport: { width: 1440, height: 900 } });

// Twelve seconds of 16-bit mono PCM whose loudness rises and falls, so the waveform has a visible shape.
function wav(seconds = 12, rate = 8000) {
  const samples = seconds * rate;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) {
    const envelope = Math.abs(Math.sin((Math.PI * i) / samples * 3));
    buffer.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * envelope * 30000), 44 + i * 2);
  }
  return buffer;
}

test("an audio attachment loads nothing until play, then plays with a wavesurfer waveform under the strict CSP", async ({ page }) => {
  const requested = [];
  const violations = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text())) violations.push(message.text());
  });
  const body = wav();
  await richClient(page, {
    port: "",
    routes: async (route, url) => {
      if (url.hostname !== "media.example" || url.pathname !== "/sigla.mp3") return false;
      requested.push(route.request().resourceType());
      await route.fulfill({ contentType: "audio/wav", headers: { "Access-Control-Allow-Origin": "*" }, body });
      return true;
    },
  });

  const player = page.locator("[data-audio-player]").first();
  await expect(player).toHaveCount(1);
  await player.scrollIntoViewIfNeeded();
  expect(await player.locator("audio").count()).toBe(0);
  expect(requested).toEqual([]);

  await player.locator("[data-audio-toggle]").click();
  await expect(player).toHaveAttribute("data-state", /playing|paused/);
  await expect.poll(() => player.evaluate((el) => el.querySelector("audio")?.currentTime || 0)).toBeGreaterThan(0.2);
  await expect(player).toHaveAttribute("data-wave", "ready");
  await expect(player).toHaveAttribute("data-state", "playing");
  expect(await player.evaluate((el) => el.querySelector("audio").getAttribute("src"))).toBe("https://media.example/sigla.mp3");
  // wavesurfer draws into canvases inside its shadow root; its <style> must have been allowed by the CSP hash.
  const shadow = await player.locator("[data-audio-wave] > div").evaluate((host) => ({
    canvases: host.shadowRoot?.querySelectorAll("canvas").length || 0,
    // Only the shadow stylesheet positions the progress layer; blocked, it would stay static.
    styled: getComputedStyle(host.shadowRoot.querySelector(".progress")).position,
  }));
  expect(shadow.canvases).toBeGreaterThan(0);
  expect(shadow.styled).toBe("absolute");
  await expect(player.locator("[data-audio-time]")).toHaveText(/\d:\d\d \/ 0:12/);
  await expect(player.locator("[data-audio-wave]")).toHaveAttribute("role", "slider");

  await player.locator("[data-audio-rate]").click();
  await expect(player.locator("[data-audio-rate]")).toHaveText("1,25×");
  const before = await player.evaluate((el) => el.querySelector("audio").currentTime);
  await player.locator("[data-audio-toggle]").click();
  await expect(player).toHaveAttribute("data-state", "paused");
  // Pausing keeps the source and the position: one <audio>, never reloaded from the start.
  expect(await player.locator("audio").count()).toBe(1);
  expect(await player.evaluate((el) => el.querySelector("audio").currentTime)).toBeGreaterThanOrEqual(before);
  await page.screenshot({ path: "artifacts/outkast-audio-player.png", clip: await player.boundingBox().then((b) => ({ x: b.x - 16, y: b.y - 16, width: b.width + 32, height: b.height + 32 })) });
  expect(violations).toEqual([]);
});
