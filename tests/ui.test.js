import { test } from "node:test";
import assert from "node:assert/strict";
import { waitFor, withClient } from "./helpers/ui-client.js";

// Every step waits for the state it depends on (see helpers/ui-client.js); nothing sleeps a fixed time.
test("client navigation, identity, search, replies and deletion with simulated relays", { timeout: 120000 }, () =>
  withClient({}, async (c) => {
    const { w, $, press, note, pubkey, privateBookmark, published, errors } = c;
    const text = (selector) => $(selector)?.textContent || "";
    await waitFor(() => /hello test/.test(text("#feed")), { what: "the first note in the timeline" });
    assert.match(text("#feed"), /hello test/);
    await press("#login");
    await waitFor(() => text("#login") !== "Connetti", { what: "the signed-in state" });
    // Polls stay visible in the feed, but there is no dedicated navigation entry.
    assert.equal($('[data-view="polls"]'), null);
    for (const view of ["following", "discover", "articles", "communities", "bookmarks", "notifications", "messages", "nwc", "settings", "relays", "global"]) {
      await press(`[data-view="${view}"]`);
      await waitFor(() => text("#content"), { what: `the ${view} page` });
      assert.ok(text("#content"));
    }
    await waitFor(() => /1/.test(text("#notifications-badge")), { what: "the unread notification badge" });
    await press('[data-view="notifications"]');
    assert.match(text("#notifications-badge"), /1/);
    await press("#notification-read-all");
    await waitFor(() => text("#notifications-badge") === "", { what: "the badge to clear" });
    assert.equal(text("#notifications-badge"), "");
    await press('[data-view="global"]');
    // jsdom has no layout; expose a visible anchor for the real picker.
    (await waitFor(() => $("[data-like]"))).getClientRects = () => [{ width: 44, height: 44 }];
    await press("[data-like]");
    await press('[data-react-unicode="❤️"]');
    await waitFor(() => $("[data-like]").getAttribute("aria-pressed") === "true", { what: "the like to be confirmed" });
    assert.equal($("[data-like]").getAttribute("aria-pressed"), "true");
    // jsdom has no layout; expose a visible anchor for the real picker.
    (await waitFor(() => $("[data-like]"))).getClientRects = () => [{ width: 44, height: 44 }];
    await press("[data-like]");
    await press('[data-react-unicode="❤️"]');
    await waitFor(() => $("[data-like]").getAttribute("aria-pressed") === "false", { what: "the like to be withdrawn" });
    assert.equal($("[data-like]").getAttribute("aria-pressed"), "false");
    if (!w.HTMLDialogElement.prototype.showModal)
      w.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
    if (!w.HTMLDialogElement.prototype.close)
      w.HTMLDialogElement.prototype.close = function () {
        this.dispatchEvent(new w.Event("close"));
      };
    await press('[data-view="bookmarks"]');
    await press("#manage-bookmarks");
    await press("#list-load");
    await waitFor(() => $("#list-editor")?.elements.private.value === privateBookmark, { what: "the private bookmark list to load" });
    assert.equal($("#list-editor").elements.private.value, privateBookmark);
    await waitFor(() => w.localStorage.getItem("outkast-bookmarks:" + pubkey), { what: "the public bookmarks to be stored" });
    assert.deepEqual(JSON.parse(w.localStorage.getItem("outkast-bookmarks:" + pubkey)), [note.id]);
    await press("#list-close");
    await press('[data-view="discover"]');
    $("#search-input").value = "test";
    $("#search-form").requestSubmit();
    await waitFor(() => /hello test/.test(text("#feed")) && /Test article/.test(text("#search-results")), { what: "the search results" });
    assert.match(text("#feed"), /hello test/);
    assert.match(text("#search-results"), /Test article/);
    await press("[data-quote]");
    await waitFor(() => $("#quote-note"), { what: "the quote dialog" });
    assert.equal($("#quote-note").value, "");
    assert.match(text(".quote-dialog .quote-preview"), /hello test/);
    assert.equal($("#note").value, "");
    await press("[data-quote-close]");
    await press('[data-view="global"]');
    assert.equal($("#note").value, "");
    $("#note").value = "persist this draft";
    $("#note").dispatchEvent(new w.Event("input"));
    await press('[data-view="discover"]');
    assert.equal($("#note").value, "persist this draft");
    $("#search-input").value = "tester@example.org";
    $("#search-form").requestSubmit();
    await waitFor(() => /Tester/.test(text("#content")), { what: "the profile found by its identifier" });
    assert.match(text("#content"), /Tester/);
    await press("#verify-nip05");
    await waitFor(() => /corrispondente/.test(text("#nip05-status")), { what: "the NIP-05 check" });
    assert.match(text("#nip05-status"), /corrispondente/);
    await press('[data-view="discover"]');
    await press("[data-reply]");
    $("#note").value = "a reply";
    await press("#publish");
    const isReply = (e) => e.kind === 1 && e.content === "a reply" && e.tags.some((t) => t[0] === "e" && t[1] === note.id);
    await waitFor(() => published.some(isReply), { what: "the reply to be published" });
    assert.ok(published.some(isReply));
    await press("[data-delete]");
    await waitFor(() => published.some((e) => e.kind === 5), { what: "the deletion to be published" });
    assert.ok(published.some((e) => e.kind === 5));
    await press("#login"); // signed in, the button opens the account menu
    await press("[data-account-logout]");
    await waitFor(() => text("#login") === "Connetti", { what: "the signed-out state" });
    assert.equal(text("#login"), "Connetti");
    assert.deepEqual(errors, []);
  }),
);

// Regression: the first screenful used to be asserted 30 ms after start. How long it really takes depends on the
// CPU and on how fast relays answer, so the client must simply get there, however slowly, without errors.
test("the first screenful appears however slowly relays answer", { timeout: 60000 }, () =>
  withClient({ latency: 150 }, async (c) => {
    assert.doesNotMatch(c.$("#feed").textContent, /hello test/, "nothing can have arrived yet");
    await waitFor(() => /hello test/.test(c.$("#feed").textContent), { what: "the first note in the timeline" });
    assert.deepEqual(c.errors, []);
  }),
);

// Regression: a failed assertion used to skip the clean-up at the end of the test and leave the app's timers
// and sockets alive, so the test process never exited.
test("a failing scenario still tears the client down", async () => {
  let seen;
  await assert.rejects(
    withClient({ latency: 40 }, async (c) => {
      seen = c;
      await waitFor(() => /hello test/.test(c.$("#feed").textContent), { what: "the first note in the timeline" });
      assert.equal(1, 2, "an assertion that fails mid-scenario");
    }),
    /an assertion that fails mid-scenario/,
  );
  assert.equal(seen.isClosed(), true);
  assert.equal(seen.pendingRelayTimers(), 0, "no relay reply is left scheduled");
  assert.ok(seen.sockets.size > 0 && [...seen.sockets].every((socket) => socket.readyState === 3), "every relay socket is closed");
  assert.ok(seen.appTimersAtClose() > 0, "the app really had timers running when the scenario failed");
  assert.equal(seen.pendingAppTimers(), 0, "none of the app's timers is left running");
});

test("waitFor reports what it was waiting for, and the last error", async () => {
  let calls = 0;
  assert.equal(await waitFor(() => ++calls >= 3 && "done", { interval: 1 }), "done");
  await assert.rejects(waitFor(() => false, { timeout: 20, interval: 1, what: "a note" }), /Timed out after 20 ms waiting for a note$/);
  await assert.rejects(
    waitFor(() => { throw new Error("not ready"); }, { timeout: 20, interval: 1, what: "the page" }),
    /waiting for the page \(last error: not ready\)/,
  );
});
