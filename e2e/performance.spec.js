import { test, expect } from "@playwright/test";
import { generateSecretKey, finalizeEvent } from "nostr-tools";
import { mkdirSync, writeFileSync } from "node:fs";
import { isolatedClient } from "./helpers/client.js";

test("raffica di note: latenza e aggiornamenti del feed", async ({ page }) => {
  test.setTimeout(120000);
  const { errors } = await isolatedClient(page);
  const keys = Array.from({ length: 4 }, generateSecretKey);
  const now = Math.floor(Date.now() / 1000);
  const notes = Array.from({ length: 160 }, (_, i) =>
    finalizeEvent(
      {
        kind: 1,
        created_at: now - i,
        tags: [],
        content: `Nota di carico ${i}: una conversazione pubblica per misurare il feed.`,
      },
      keys[i % 4],
    ),
  );
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    window.__perf = {
      longTasks: [],
      mutations: 0,
      frames: [],
      start: performance.now(),
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        window.__perf.longTasks.push(entry.duration);
    }).observe({ type: "longtask" });
    new MutationObserver((records) => {
      window.__perf.mutations += records.filter(
        (r) => r.type === "childList",
      ).length;
    }).observe(document.querySelector("#feed"), {
      childList: true,
      subtree: true,
    });
    let previous = performance.now();
    const frame = (time) => {
      window.__perf.frames.push(time - previous);
      previous = time;
      window.__perf.raf = requestAnimationFrame(frame);
    };
    window.__perf.raf = requestAnimationFrame(frame);
  });
  await page.evaluate((notes) => window.__testDeliver(notes), notes);
  await expect(page.locator(".note[data-note-id]")).toHaveCount(40);
  await page.waitForTimeout(1200);
  const metrics = await page.evaluate(() => {
    cancelAnimationFrame(window.__perf.raf);
    const p = window.__perf;
    return {
      duration: Math.round(performance.now() - p.start),
      mutations: p.mutations,
      longTasks: p.longTasks.length,
      blockingMs: Math.round(
        p.longTasks.reduce((sum, n) => sum + Math.max(0, n - 50), 0),
      ),
      maxFrameMs: Math.round(Math.max(...p.frames)),
      maxTaskMs: Math.round(Math.max(0, ...p.longTasks)),
    };
  });
  mkdirSync("artifacts", { recursive: true });
  writeFileSync(
    `artifacts/performance-${process.env.PERF_LABEL || "current"}.json`,
    JSON.stringify(metrics, null, 2),
  );
  console.log("Feed benchmark (Chromium, CPU 4×):", metrics);
  expect(metrics.mutations).toBeLessThan(1600);
  expect(metrics.maxTaskMs).toBeLessThan(1000);
  expect(errors).toEqual([]);
});
