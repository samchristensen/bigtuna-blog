/**
 * Integration test against the real database (skipped when DATABASE_URL is unset): views follow the
 * read rule and keep the owner's visits apart (signed in, cookie, or network) and never count bots, readers are named and everyone else is anonymous,
 * visitor hashes change with the day and the old salt is gone, and engagement accumulates.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, describe, mock, test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { postInvites, postViews, posts, user, viewSalts } from "@/db/schema";
import type { Viewer } from "./session";
import type * as ViewsModule from "./views";
import { mockSession, testSession } from "./test-session";

const run = randomBytes(4).toString("hex");
const slug = (n: string) => `v-${run}-${n}`;
const person = (n: string, isOwner = false): Viewer => ({ id: `v-${run}-${n}`, email: `${n}-${run}@example.com`, name: n, isOwner });
const alice = person("alice");
const bob = person("bob");
const owner = person("owner", true);

// Days long past, so the salts this test creates and deletes are never a real day's.
const DAY1 = new Date("2001-01-01T12:00:00Z");
const DAY2 = new Date("2001-01-02T12:00:00Z");
const browser = { ip: `203.0.113.${randomBytes(1)[0]}-${run}`, userAgent: "Mozilla/5.0 (Macintosh) Safari/605.1.15" };

describe("post views", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, () => {
  let views: typeof ViewsModule;
  const ids: Record<string, string> = {};

  before(async () => {
    // See public-surfaces.test.ts: connection() must be stubbed before the modules load.
    mock.module("next/server", { namedExports: { connection: async () => {} } });
    mockSession();
    testSession.viewer = owner;
    views = await import("./views");
    await runMigrations();
    const db = getDb();
    process.env.OWNER_EMAIL = owner.email;
    await db.insert(user).values([alice, bob, owner].map((p) => ({ id: p.id, email: p.email, name: p.name })));
    const specs = [
      { n: "pub", status: "published", visibility: "public" },
      { n: "priv", status: "published", visibility: "private" },
      { n: "draft", status: "draft", visibility: "public" },
    ] as const;
    for (const sp of specs) {
      const [p] = await db.insert(posts).values({ slug: slug(sp.n), status: sp.status, visibility: sp.visibility, publishedAt: DAY1 }).returning({ id: posts.id });
      ids[sp.n] = p.id;
    }
    await db.insert(postInvites).values({ postId: ids.priv, email: alice.email });
  });

  after(async () => {
    const db = getDb();
    await db.delete(posts).where(inArray(posts.id, Object.values(ids)));
    await db.delete(user).where(inArray(user.id, [alice, bob, owner].map((p) => p.id)));
    await db.delete(viewSalts).where(inArray(viewSalts.day, ["2001-01-01", "2001-01-02"]));
    await closeDb();
  });

  const view = (n: string, viewer: Viewer | null, opts: { referrer?: string; userAgent?: string; now?: Date } = {}) => {
    const id = randomUUID();
    const client = { ...browser, userAgent: opts.userAgent ?? browser.userAgent };
    return views.recordView({ id, slug: slug(n), referrer: opts.referrer ?? "" }, viewer, client, opts.now ?? DAY1).then((recorded) => ({ id, recorded }));
  };
  const row = async (id: string) => (await getDb().select().from(postViews).where(eq(postViews.id, id)))[0];

  test("records anonymous and signed-in readers, never bots or posts the viewer cannot read", async () => {
    const anon = await view("pub", null, { referrer: "https://www.news.ycombinator.com/item?id=1" });
    assert.ok(anon.recorded);
    const anonRow = await row(anon.id);
    assert.deepEqual({ kind: anonRow.viewerKind, user: anonRow.userId, ref: anonRow.referrer }, { kind: "anonymous", user: null, ref: "news.ycombinator.com" });

    const invited = await view("priv", alice);
    assert.ok(invited.recorded);
    const invitedRow = await row(invited.id);
    assert.deepEqual({ kind: invitedRow.viewerKind, user: invitedRow.userId, ref: invitedRow.referrer }, { kind: "reader", user: alice.id, ref: null });

    const refused = [
      await view("priv", null),
      await view("priv", bob),
      await view("draft", null),
      await view("missing", null),
      await view("pub", null, { userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1)" }),
      await view("pub", null, { userAgent: "Mozilla/5.0 HeadlessChrome/140.0" }),
    ];
    assert.deepEqual(refused.map((r) => r.recorded), refused.map(() => false));
    const stored = await getDb().select({ id: postViews.id }).from(postViews).where(inArray(postViews.id, refused.map((r) => r.id)));
    assert.equal(stored.length, 0);
  });

  test("the owner's visits are kept but flagged: signed in, by cookie, or from a network they were seen on", async () => {
    const own = await import("./own-traffic");
    const net = `198.51.100.${randomBytes(1)[0]}-${run}`;
    const viewFrom = (viewer: Viewer | null, client: { ip: string; userAgent: string; ownerCookie?: boolean }) => {
      const id = randomUUID();
      return views.recordView({ id, slug: slug("pub"), referrer: "" }, viewer, client).then(async () => (await row(id)).own);
    };
    const ua = browser.userAgent;
    assert.equal(await viewFrom(null, { ip: net, userAgent: ua }), false, "a stranger on a network we have never seen the owner on");
    assert.equal(await viewFrom(owner, { ip: net, userAgent: ua }), true, "signed in as the owner");
    assert.equal(await viewFrom(null, { ip: net, userAgent: "Mozilla/5.0 (Windows) Firefox/150" }), true, "signed out, same network, another browser");
    assert.equal(await viewFrom(null, { ip: "198.51.100.250", userAgent: ua, ownerCookie: true }), true, "signed out elsewhere, with the owner cookie");
    assert.equal(await viewFrom(alice, { ip: "198.51.100.251", userAgent: ua }), false, "another signed-in reader elsewhere");
    assert.ok(own.hasOwnerCookie("a=b; bt_own=1"));
    assert.ok(!own.hasOwnerCookie("bt_own=0; xbt_own=1"));
    await own.forgetOwnerNetwork(net);
    assert.equal(await viewFrom(null, { ip: net, userAgent: ua }), false, "forgotten networks are strangers again");
  });

  test("one browser is the same visitor all day, a different one the next day, and the old salt is deleted", async () => {
    const a = await row((await view("pub", null, { now: DAY1 })).id);
    const b = await row((await view("pub", null, { now: DAY1 })).id);
    const other = await row((await view("pub", null, { now: DAY1, userAgent: "Mozilla/5.0 (iPhone) Mobile Safari" })).id);
    assert.equal(a.visitor, b.visitor);
    assert.notEqual(a.visitor, other.visitor);

    const nextDay = await row((await view("pub", null, { now: DAY2 })).id);
    assert.notEqual(nextDay.visitor, a.visitor);
    const salts = await getDb().select({ day: viewSalts.day }).from(viewSalts).where(eq(viewSalts.day, "2001-01-01"));
    assert.equal(salts.length, 0, "day 1's salt is gone once day 2 began");
  });

  test("engagement adds up, keeps the furthest point read, and is capped", async () => {
    const { id } = await view("pub", null);
    await views.recordEngagement({ id, ms: 40_000, pct: 70 });
    await views.recordEngagement({ id, ms: 5_000, pct: 30 });
    const r = await row(id);
    assert.deepEqual({ ms: r.engagedMs, pct: r.readPct }, { ms: 45_000, pct: 70 });

    await views.recordEngagement({ id, ms: 10 * 60 * 60 * 1000, pct: 100 });
    assert.equal((await row(id)).engagedMs, 45_000 + 60 * 60 * 1000, "one beacon counts for at most an hour");

    await views.recordEngagement({ id: randomUUID(), ms: 1000, pct: 50 }); // unknown view: ignored, no error
  });

  test("referrerHost keeps web and app hosts only", () => {
    assert.equal(views.referrerHost("https://www.google.com/search?q=x"), "google.com");
    assert.equal(views.referrerHost("android-app://com.slack/"), "com.slack");
    assert.equal(views.referrerHost(""), null);
    assert.equal(views.referrerHost("javascript:alert(1)"), null);
  });

  test("stats count visitors per day, split anonymous from readers, and list invited readers who have not opened the post", async () => {
    const db = getDb();
    const [p] = await db.insert(posts).values({ slug: slug("stats"), status: "published", visibility: "private", publishedAt: DAY1 }).returning({ id: posts.id });
    ids.stats = p.id;
    const carol = `carol-${run}@example.com`; // invited, never opened it
    await db.insert(postInvites).values([alice.email, carol].map((email) => ({ postId: p.id, email })));
    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const v = (visitor: string, createdAt: Date, engagedMs: number, readPct: number, reader?: Viewer, own = false) => ({
      own,
      id: randomUUID(),
      postId: p.id,
      viewerKind: reader ? ("reader" as const) : ("anonymous" as const),
      userId: reader?.id ?? null,
      visitor,
      engagedMs,
      readPct,
      createdAt,
    });
    await db.insert(postViews).values([
      v("a", now, 30_000, 100),
      v("a", now, 0, 10), // same browser, same day: one visitor; reported no time
      v("a", yesterday, 60_000, 95), // same browser, another day: another visitor
      v("b", now, 10_000, 50, alice),
      v("me", now, 90_000, 100, owner, true), // the owner reading their own post
    ]);

    const range = views.statsRange(7);
    const totals = await views.viewTotals(range, p.id);
    assert.deepEqual(totals, {
      views: 4,
      visitors: 3,
      anonymousViews: 3,
      readers: 1,
      medianEngagedMs: 30_000,
      readToEnd: 0.5,
      previous: { views: 0, visitors: 0 },
    });

    const withOwn = await views.viewTotals(views.statsRange(7, { includeOwn: true }), p.id);
    assert.deepEqual({ views: withOwn.views, readers: withOwn.readers }, { views: 5, readers: 2 }, "includeOwn counts the owner's visit");

    const daily = await views.dailyViews(range, p.id);
    assert.equal(daily.length, 7);
    assert.deepEqual(daily.slice(-2).map(({ anonymousViews, readerViews, visitors }) => ({ anonymousViews, readerViews, visitors })), [
      { anonymousViews: 1, readerViews: 0, visitors: 1 },
      { anonymousViews: 2, readerViews: 1, visitors: 2 },
    ]);

    const postRow = (await views.postViewStats(range)).find((s) => s.id === p.id);
    assert.equal(postRow?.views, 4);
    assert.equal(postRow?.lastViewAt, now.toISOString().slice(0, 19) + "Z", "last view is an ISO timestamp");

    const readers = await views.postReaders(p.id);
    assert.ok(!readers.some((r) => r.email === owner.email), "the owner is not listed as a reader unless asked");
    assert.ok((await views.postReaders(p.id, true)).some((r) => r.email === owner.email));
    assert.deepEqual(
      readers.map(({ email, invited, views: n, furthestPct }) => ({ email, invited, views: n, furthestPct })),
      [
        { email: alice.email, invited: true, views: 1, furthestPct: 50 },
        { email: carol, invited: true, views: 0, furthestPct: 0 },
      ],
    );
  });
});
