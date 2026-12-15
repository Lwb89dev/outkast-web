import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PREFERENCES, sanitizePreferences, loadPreferences, getPreferences } from "../src/services/preferences.js";
import { saveSetting, resetPreferences } from "../src/services/settings-schema.js";

test("Nostrich opt-in requires a real boolean and stays local to the selected identity", () => {
  assert.equal(DEFAULT_PREFERENCES.followerIndex, false);
  for (const value of [undefined, null, false, 1, "true", "false"])
    assert.equal(sanitizePreferences({ followerIndex: value }).followerIndex, false);
  assert.equal(sanitizePreferences({ followerIndex: true }).followerIndex, true);
  const previous = globalThis.localStorage, rows = new Map();
  globalThis.localStorage = { getItem: (key) => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, value) };
  try {
    loadPreferences("a".repeat(64));
    assert.equal(getPreferences().followerIndex, false);
    assert.throws(() => saveSetting("followerIndex", "true"));
    saveSetting("followerIndex", true);
    loadPreferences("b".repeat(64));
    assert.equal(getPreferences().followerIndex, false);
    loadPreferences("a".repeat(64));
    assert.equal(getPreferences().followerIndex, true);
    resetPreferences();
    assert.equal(getPreferences().followerIndex, false);
  } finally {
    globalThis.localStorage = previous;
    loadPreferences();
  }
});
