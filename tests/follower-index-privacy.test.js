import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_PREFERENCES, sanitizePreferences, loadPreferences, getPreferences } from "../src/services/preferences.js";
import { saveSetting, resetPreferences } from "../src/services/settings-schema.js";

test("Nostrich follower index is enabled by default, requires a real boolean and stays local to the selected identity", () => {
  assert.equal(DEFAULT_PREFERENCES.followerIndex, true);
  for (const value of [undefined, null, true, 1, "true", "false"])
    assert.equal(sanitizePreferences({ followerIndex: value }).followerIndex, true);
  assert.equal(sanitizePreferences({ followerIndex: false }).followerIndex, false);
  const previous = globalThis.localStorage, rows = new Map();
  globalThis.localStorage = { getItem: (key) => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, value) };
  try {
    loadPreferences("a".repeat(64));
    assert.equal(getPreferences().followerIndex, true);
    assert.throws(() => saveSetting("followerIndex", "false"));
    saveSetting("followerIndex", false);
    loadPreferences("b".repeat(64));
    assert.equal(getPreferences().followerIndex, true);
    loadPreferences("a".repeat(64));
    assert.equal(getPreferences().followerIndex, false);
    resetPreferences();
    assert.equal(getPreferences().followerIndex, true);
  } finally {
    globalThis.localStorage = previous;
    loadPreferences();
  }
});
