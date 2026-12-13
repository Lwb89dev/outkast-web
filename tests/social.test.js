import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSecretKey, getPublicKey, finalizeEvent } from "nostr-tools";
import {
  articleTemplate,
  tag,
  coordinate,
  latestAddressable,
  pollTemplate,
  pollResults,
  voteTemplate,
  communityTemplate,
  communityPost,
  approvalTemplate,
  approvedPost,
} from "../src/services/social-content.js";
const key = generateSecretKey(),
  identity = getPublicKey(key),
  otherKey = generateSecretKey(),
  other = getPublicKey(otherKey);
const sign = (e, k = key) => finalizeEvent(e, k);

test("articles update a stable address, retain first publication and preserve unknown metadata", () => {
  const first = sign(
    articleTemplate(
      {
        identifier: "my-article",
        title: "Title",
        content: "# Text",
        summary: "Summary",
        topics: "nostr",
      },
      identity,
    ),
  );
  first.tags.push(["custom", "preserved"]);
  const update = sign(
    articleTemplate(
      { identifier: "different", title: "Updated", content: "New text" },
      identity,
      first,
    ),
  );
  assert.equal(coordinate(first), coordinate(update));
  assert.equal(tag(first, "published_at"), tag(update, "published_at"));
  assert.ok(update.tags.some((t) => t[0] === "custom"));
  assert.equal(latestAddressable([first, update]).length, 1);
  assert.equal(latestAddressable([first, update])[0].content, "New text");
  assert.throws(
    () => articleTemplate({ title: "No" }, other, first),
    /tuoi articoli/,
  );
});
test("an article may carry a public https cover, which an edit can change or remove", () => {
  const base = { identifier: "with-cover", title: "Title", content: "Body" };
  const first = sign(articleTemplate({ ...base, image: " https://media.example/cover.png " }, identity));
  assert.deepEqual(first.tags.filter((t) => t[0] === "image"), [["image", "https://media.example/cover.png"]]);
  const swapped = sign(articleTemplate({ ...base, image: "https://media.example/other.png" }, identity, first));
  assert.deepEqual(swapped.tags.filter((t) => t[0] === "image"), [["image", "https://media.example/other.png"]], "one cover, the new one");
  const cleared = sign(articleTemplate({ ...base, image: "" }, identity, swapped));
  assert.equal(cleared.tags.some((t) => t[0] === "image"), false);
  assert.equal(articleTemplate(base, identity).tags.some((t) => t[0] === "image"), false, "the cover is optional");
  for (const bad of ["http://media.example/c.png", "javascript:alert(1)", "https://192.168.1.4/c.png", "not a url"])
    assert.throws(() => articleTemplate({ ...base, image: bad }, identity), /Copertina/, bad);
});
test("polls count latest response per key, respect type and exclude late, early or future votes", () => {
  const now = Math.floor(Date.now() / 1000),
    poll = sign(
      pollTemplate(
        {
          question: "Pick one",
          options: "Yes\nNo",
          type: "singlechoice",
          ends: new Date((now + 100) * 1000).toISOString(),
        },
        identity,
        ["wss://example.org"],
      ),
    );
  poll.created_at = now - 20;
  const vote = (choices, time, k = key) =>
    sign(
      {
        kind: 1018,
        created_at: time,
        tags: [["e", poll.id], ...choices.map((c) => ["response", c])],
        content: "",
      },
      k,
    );
  const early = vote(["1"], now - 21),
    first = vote(["1"], now - 10),
    last = vote(["2", "1"], now - 5),
    late = vote(["1"], now + 101),
    future = vote(["1"], now + 1, otherKey);
  const result = pollResults(poll, [early, first, last, late, future], now);
  assert.deepEqual(result.counts, { 1: 0, 2: 1 });
  assert.equal(result.voters, 1);
  assert.throws(() => voteTemplate(poll, ["1", "2"], identity), /opzioni/);
  const multi = {
    ...poll,
    tags: poll.tags.map((t) =>
      t[0] === "polltype" ? ["polltype", "multiplechoice"] : t,
    ),
  };
  const multiple = pollResults(multi, [last], now);
  assert.deepEqual(multiple.counts, { 1: 1, 2: 1 });
  const expired = {
    ...poll,
    tags: poll.tags.map((t) =>
      t[0] === "endsAt" ? ["endsAt", String(now - 1)] : t,
    ),
  };
  assert.throws(() => voteTemplate(expired, ["1"], identity), /terminato/);
});
test("community approvals require a current moderator and the exact signed post", () => {
  const community = sign(
    communityTemplate(
      {
        identifier: "test",
        name: "Test",
        description: "D",
        moderators: other,
        relays: "wss://example.org",
      },
      identity,
    ),
  );
  const post = sign(communityPost(community, "hello", identity));
  assert.equal(post.kind, 1111);
  assert.ok(
    post.tags.some((t) => t[0] === "A" && t[1] === coordinate(community)),
  );
  const approval = sign(approvalTemplate(community, post, other), otherKey);
  assert.equal(approvedPost(community, approval)?.id, post.id);
  const outsider = generateSecretKey();
  const forged = sign({ ...approval }, outsider);
  assert.equal(approvedPost(community, forged), null);
  const changed = {
    ...community,
    tags: community.tags.filter((t) => !(t[0] === "p" && t[1] === other)),
  };
  assert.equal(approvedPost(changed, approval), null);
  const tampered = sign(
    { ...approval, content: JSON.stringify({ ...post, content: "changed" }) },
    otherKey,
  );
  assert.equal(approvedPost(community, tampered), null);
  const nested = communityPost(community, "reply", other, post);
  assert.ok(nested.tags.some((t) => t[0] === "e" && t[1] === post.id));
  assert.ok(nested.tags.some((t) => t[0] === "A"));
});

test("notifications open referenced notes and the correct community or article", async () => {
  const { notificationTarget } =
    await import("../src/lib/notification-target.js");
  const id = "ab".repeat(32);
  assert.deepEqual(
    notificationTarget({ kind: 7, id: "cd".repeat(32), tags: [["e", id]] }),
    { page: "thread", id },
  );
  assert.equal(
    notificationTarget({
      kind: 1111,
      tags: [["A", "30023:" + identity + ":article"]],
    }).page,
    "article",
  );
  assert.equal(
    notificationTarget({
      kind: 4550,
      tags: [
        ["a", "34550:" + identity + ":community"],
        ["e", id],
      ],
    }).page,
    "community",
  );
});
