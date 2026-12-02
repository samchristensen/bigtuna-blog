import assert from "node:assert/strict";
import { test } from "node:test";
import { canReadPost, isLive } from "./access";

const owner = { email: "sam@example.com", isOwner: true };
const friend = { email: "Friend@Example.com", isOwner: false };
const stranger = { email: "stranger@example.com", isOwner: false };

const publicPost = { status: "published", visibility: "public" } as const;
const privatePost = { status: "published", visibility: "private" } as const;
const draft = { status: "draft", visibility: "public" } as const;
const privateDraft = { status: "draft", visibility: "private" } as const;
const invited = ["friend@example.com"];

test("anyone can read a published public post", () => {
  assert.equal(canReadPost(publicPost, null, []), true);
  assert.equal(canReadPost(publicPost, stranger, []), true);
});

test("drafts are owner-only, even when public or when the viewer is invited", () => {
  assert.equal(canReadPost(draft, null, []), false);
  assert.equal(canReadPost(draft, stranger, []), false);
  assert.equal(canReadPost(privateDraft, friend, invited), false);
  assert.equal(canReadPost(draft, owner, []), true);
  assert.equal(canReadPost(privateDraft, owner, []), true);
});

test("a published private post is readable only by the owner and invited emails", () => {
  assert.equal(canReadPost(privatePost, null, invited), false);
  assert.equal(canReadPost(privatePost, stranger, invited), false);
  assert.equal(canReadPost(privatePost, friend, invited), true); // case-insensitive match
  assert.equal(canReadPost(privatePost, owner, []), true);
});

test("an empty invite list admits nobody but the owner", () => {
  assert.equal(canReadPost(privatePost, friend, []), false);
});

test("a scheduled post is invisible before publishAt and visible after (injected clock)", () => {
  const at = new Date("2026-12-10T09:00:00Z");
  const before = new Date("2026-12-10T08:59:59Z");
  const after = new Date("2026-12-10T09:00:00Z");
  const scheduled = { status: "scheduled", visibility: "public", publishAt: at } as const;
  const scheduledPrivate = { status: "scheduled", visibility: "private", publishAt: at } as const;

  assert.equal(isLive(scheduled, before), false);
  assert.equal(isLive(scheduled, after), true);
  assert.equal(canReadPost(scheduled, null, [], before), false);
  assert.equal(canReadPost(scheduled, stranger, [], before), false);
  assert.equal(canReadPost(scheduled, null, [], after), true);

  // Private scheduled posts still need an invite once live; the owner can always preview.
  assert.equal(canReadPost(scheduledPrivate, friend, invited, before), false);
  assert.equal(canReadPost(scheduledPrivate, friend, invited, after), true);
  assert.equal(canReadPost(scheduledPrivate, stranger, invited, after), false);
  assert.equal(canReadPost(scheduledPrivate, owner, [], before), true);
});

test("a scheduled post without a publish time never goes live", () => {
  const broken = { status: "scheduled", visibility: "public", publishAt: null } as const;
  assert.equal(canReadPost(broken, null, [], new Date("2100-01-01")), false);
});
