/**
 * Integration test against the real database (skipped when DATABASE_URL is unset): a reader's account
 * page lists only what they may still read, renaming cleans the name, and deleting an account removes
 * it with its comments, sessions and sign-ins, anonymises its views, keeps the owner's lists (bans,
 * People, invites), and never touches the owner.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, mock, test } from "node:test";
import { eq, inArray, like } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import {
  account,
  bannedEmails,
  comments as commentsTable,
  people as peopleTable,
  postInvites,
  postViews,
  posts,
  rateLimits,
  session,
  user,
} from "@/db/schema";
import type * as AccountModule from "./account";
import type * as CommentsModule from "./comments";
import type { Viewer } from "./session";
import { mockSession, testSession } from "./test-session";

const run = randomBytes(4).toString("hex");
const slug = (n: string) => `acct-${run}-${n}`;
const person = (n: string, isOwner = false): Viewer => ({ id: `a-${run}-${n}`, email: `${n}-${run}@example.com`, name: n, isOwner });
const alice = person("alice");
const bob = person("bob");
const owner = person("owner", true);
const everyone = [alice, bob, owner];

describe("reader accounts", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, () => {
  let acct: typeof AccountModule;
  let comments: typeof CommentsModule;
  const ids: Record<string, string> = {};
  const ip = `ip-${run}`;

  before(async () => {
    // See public-surfaces.test.ts: connection() must be stubbed before the modules load.
    mock.module("next/server", { namedExports: { connection: async () => {} } });
    mockSession();
    testSession.viewer = owner;
    acct = await import("./account");
    comments = await import("./comments");
    await runMigrations();
    const db = getDb();
    process.env.OWNER_EMAIL = owner.email;
    await db.insert(user).values(everyone.map((p) => ({ id: p.id, email: p.email, name: p.name })));
    for (const [n, visibility] of [
      ["pub", "public"],
      ["priv", "private"],
    ] as const) {
      const [p] = await db
        .insert(posts)
        .values({ slug: slug(n), title: `T ${n}`, status: "published", visibility, publishedAt: new Date() })
        .returning({ id: posts.id });
      ids[n] = p.id;
    }
    await db.insert(postInvites).values({ postId: ids.priv, email: alice.email });
    await db.insert(peopleTable).values({ email: alice.email });
    await db.insert(account).values([
      { id: `acc-${run}-g`, accountId: `g-${run}`, providerId: "google", userId: alice.id },
      { id: `acc-${run}-h`, accountId: `h-${run}`, providerId: "github", userId: alice.id },
    ]);
    await db.insert(session).values({ id: `s-${run}`, token: `tok-${run}`, userId: alice.id, expiresAt: new Date(Date.now() + 86_400_000) });
  });

  after(async () => {
    const db = getDb();
    await db.delete(posts).where(inArray(posts.slug, Object.keys(ids).map(slug)));
    await db.delete(user).where(inArray(user.id, everyone.map((p) => p.id)));
    await db.delete(bannedEmails).where(inArray(bannedEmails.email, everyone.map((p) => p.email)));
    await db.delete(peopleTable).where(inArray(peopleTable.email, everyone.map((p) => p.email)));
    await db.delete(rateLimits).where(like(rateLimits.key, `%${run}%`));
    await closeDb();
  });

  test("a sign-in counts as fresh for 15 minutes", () => {
    const now = new Date("2026-01-01T12:00:00Z");
    assert.equal(acct.isFreshSignIn(null, now), false);
    assert.equal(acct.isFreshSignIn(new Date("2026-01-01T11:46:00Z"), now), true);
    assert.equal(acct.isFreshSignIn(new Date("2026-01-01T11:45:00Z"), now), false);
  });

  test("the overview lists sign-in methods and only comments on posts the reader can still open", async () => {
    await comments.addComment(slug("pub"), alice, { body: "public one" }, ip);
    await comments.addComment(slug("priv"), alice, { body: "private one" }, ip);
    await comments.addComment(slug("pub"), alice, { body: "deleted one" }, ip);
    const [gone] = await getDb().select({ id: commentsTable.id }).from(commentsTable).where(eq(commentsTable.body, "deleted one"));
    assert.ok(await comments.deleteComment(gone.id, alice));

    let o = await acct.getAccountOverview(alice);
    assert.equal(o.name, "alice");
    assert.deepEqual([...o.methods].sort(), ["github", "google"]);
    assert.deepEqual(o.comments.map((c) => c.body).sort(), ["private one", "public one"]);
    assert.equal(o.unlistedComments, 0);

    // Invite withdrawn: the comment is counted, but the private post is not named.
    await getDb().delete(postInvites).where(eq(postInvites.postId, ids.priv));
    o = await acct.getAccountOverview(alice);
    assert.deepEqual(o.comments.map((c) => c.postTitle), ["T pub"]);
    assert.equal(o.unlistedComments, 1);
    await getDb().insert(postInvites).values({ postId: ids.priv, email: alice.email });

    assert.deepEqual((await acct.getAccountOverview(bob)).comments, []);
  });

  test("renaming cleans the name and refuses an empty one", async () => {
    assert.deepEqual(await acct.renameAccount(alice, "  Alice \n  Liddell "), { ok: true, name: "Alice Liddell" });
    const [row] = await getDb().select({ name: user.name }).from(user).where(eq(user.id, alice.id));
    assert.equal(row.name, "Alice Liddell");
    assert.equal((await acct.renameAccount(alice, "   ")).ok, false);
    const long = await acct.renameAccount(alice, "x".repeat(200));
    assert.ok(long.ok && long.name.length === 60);
  });

  test("the owner's account cannot be deleted", async () => {
    assert.equal(await acct.deleteAccount(owner), false);
    // Even when the viewer object claims otherwise, the stored address decides.
    assert.equal(await acct.deleteAccount({ ...owner, isOwner: false }), false);
    assert.equal((await getDb().select().from(user).where(eq(user.id, owner.id))).length, 1);
  });

  test("deleting removes the account and its data, anonymises views, and keeps the owner's lists", async () => {
    const db = getDb();
    const viewId = randomUUID();
    await db.insert(postViews).values({ id: viewId, postId: ids.pub, viewerKind: "reader", userId: alice.id, visitor: `v-${run}` });
    await db.insert(bannedEmails).values({ email: alice.email });
    const counters = like(rateLimits.key, `comment:user%:${alice.id}`);
    assert.equal((await db.select().from(rateLimits).where(counters)).length, 2);

    assert.equal(await acct.deleteAccount(alice), true);

    assert.equal((await db.select().from(user).where(eq(user.id, alice.id))).length, 0);
    assert.equal((await db.select().from(commentsTable).where(eq(commentsTable.userId, alice.id))).length, 0);
    assert.equal((await db.select().from(session).where(eq(session.userId, alice.id))).length, 0);
    assert.equal((await db.select().from(account).where(eq(account.userId, alice.id))).length, 0);
    assert.equal((await db.select().from(rateLimits).where(counters)).length, 0);
    const [view] = await db.select({ userId: postViews.userId }).from(postViews).where(eq(postViews.id, viewId));
    assert.equal(view.userId, null);
    assert.equal((await db.select().from(bannedEmails).where(eq(bannedEmails.email, alice.email))).length, 1);
    assert.equal((await db.select().from(peopleTable).where(eq(peopleTable.email, alice.email))).length, 1);
    assert.equal((await db.select().from(postInvites).where(eq(postInvites.email, alice.email))).length, 1);

    // Nobody else is touched, and a second attempt finds nothing.
    assert.equal((await db.select().from(user).where(inArray(user.id, [bob.id, owner.id]))).length, 2);
    assert.equal(await acct.deleteAccount(alice), false);
  });
});
