/**
 * Integration test against the real database (skipped when DATABASE_URL is unset). It proves the
 * public surfaces (feed, sitemap, Open Graph card data) never include private or draft posts, that
 * series and covers follow the read rule, and that the SQL read rule agrees with canReadPost.
 */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, mock, test } from "node:test";
import { inArray } from "drizzle-orm";
import { closeDb, getDb } from "@/db";
import { runMigrations } from "@/db/migrate";
import { postInvites, posts, series, siteContent } from "@/db/schema";
import { canReadPost, isLive } from "./access";
import type * as PostsModule from "./posts";
import { renderFeed, sitemapEntries } from "./seo";
import type { Viewer } from "./session";
import { mockSession, testSession } from "./test-session";

const run = randomBytes(4).toString("hex");
const slug = (n: string) => `t-${run}-${n}`;
const title = (n: string) => `Title ${run} ${n}`;
const cover = (n: string) => `/media/2026-01/${run}-${n}.png`;
const viewer = (email: string, isOwner = false): Viewer => ({ id: email, email, name: email, isOwner });

const alice = viewer("alice@example.com");
const bob = viewer("bob@example.com");
const owner = viewer("owner@example.com", true);

// Scheduled posts go live far in the future, so tests on the real clock see them as not yet live and
// tests that inject a clock after this moment see them live.
const AT = new Date("2100-01-01T12:00:00Z");
const BEFORE = new Date(AT.getTime() - 1000);
const AFTER = new Date(AT.getTime() + 1000);

type Spec = {
  n: string;
  status: "draft" | "published" | "scheduled";
  visibility: "public" | "private";
  invited?: string[];
  pos?: number;
  project?: boolean;
  publishAt?: Date;
};
const specs: Spec[] = [
  { n: "pub", status: "published", visibility: "public", pos: 1, project: true },
  { n: "priv", status: "published", visibility: "private", invited: ["alice@example.com"], pos: 2, project: true },
  { n: "priv2", status: "published", visibility: "private", invited: ["bob@example.com"], pos: 3 },
  { n: "draft", status: "draft", visibility: "public" },
  { n: "privdraft", status: "draft", visibility: "private", invited: ["alice@example.com"] },
  { n: "sched", status: "scheduled", visibility: "public", publishAt: AT },
  { n: "schedpriv", status: "scheduled", visibility: "private", invited: ["alice@example.com"], publishAt: AT },
];

describe("public surfaces", { skip: !process.env.DATABASE_URL && "DATABASE_URL is not set" }, () => {
  let seriesId: string;
  let queries: typeof PostsModule;

  before(async () => {
    // posts.ts calls next's connection() to opt out of prerendering, which throws outside a request.
    // (namedExports: CI runs Node 22, which predates the newer `exports` option.)
    // The mock must exist before the module loads, so it is imported dynamically (tests run as CJS: no top-level await).
    mock.module("next/server", { namedExports: { connection: async () => {} } });
    mockSession();
    testSession.viewer = owner;
    queries = await import("./posts");
    await runMigrations();
    const db = getDb();
    const [s] = await db.insert(series).values({ slug: slug("series"), title: `Series ${run}` }).returning({ id: series.id });
    seriesId = s.id;
    for (const sp of specs) {
      const [p] = await db
        .insert(posts)
        .values({
          slug: slug(sp.n),
          title: title(sp.n),
          description: `desc ${sp.n}`,
          status: sp.status,
          visibility: sp.visibility,
          publishedAt: sp.status === "published" ? new Date("2026-01-02T03:04:05Z") : (sp.publishAt ?? null),
          publishAt: sp.publishAt ?? null,
          isProject: !!sp.project,
          coverImage: sp.project ? cover(sp.n) : null,
          seriesId: sp.pos ? seriesId : null,
          seriesPosition: sp.pos ?? null,
        })
        .returning({ id: posts.id });
      if (sp.invited) await db.insert(postInvites).values(sp.invited.map((email) => ({ postId: p.id, email })));
    }
  });

  after(async () => {
    const db = getDb();
    await db.delete(posts).where(inArray(posts.slug, specs.map((s) => slug(s.n))));
    await db.delete(series).where(inArray(series.id, [seriesId]));
    await closeDb();
  });

  test("feed and sitemap list only public published posts", async () => {
    const list = await queries.listVisiblePosts(null);
    const feed = renderFeed(list, "https://example.test", new Date());
    const map = sitemapEntries(list, "https://example.test").map((e) => e.url);
    assert.ok(feed.includes(slug("pub")) && feed.includes(title("pub")));
    assert.ok(map.includes(`https://example.test/writing/${slug("pub")}`));
    for (const hidden of ["priv", "priv2", "draft", "privdraft", "sched", "schedpriv"]) {
      assert.ok(!feed.includes(slug(hidden)) && !feed.includes(title(hidden)), `feed leaks ${hidden}`);
      assert.ok(!map.some((u) => u.includes(slug(hidden))), `sitemap leaks ${hidden}`);
    }
  });

  test("the Open Graph card reads the anonymous post, which is null for non-public posts", async () => {
    assert.equal((await queries.getPostBySlug(slug("pub"), null))?.title, title("pub"));
    for (const hidden of ["priv", "priv2", "draft", "privdraft", "sched", "schedpriv", "missing"]) assert.equal(await queries.getPostBySlug(slug(hidden), null), null);
  });

  test("the SQL listing agrees with canReadPost for every viewer", async () => {
    for (const v of [null, alice, bob, owner]) {
      for (const now of [BEFORE, AFTER]) {
        const listed = new Set((await queries.listVisiblePosts(v, now)).map((p) => p.slug));
        for (const sp of specs) {
          const expected = isLive(sp, now) && canReadPost(sp, v, sp.invited ?? [], now);
          assert.equal(listed.has(slug(sp.n)), expected, `${v?.email ?? "anon"} / ${sp.n} / ${now.toISOString()}`);
        }
      }
    }
  });

  test("a scheduled post reaches the feed and sitemap exactly at publishAt (injected clock)", async () => {
    const feed = async (now: Date) => renderFeed(await queries.listVisiblePosts(null, now), "https://example.test", now);
    assert.ok(!(await feed(BEFORE)).includes(slug("sched")));
    assert.ok((await feed(AFTER)).includes(slug("sched")));
    // The private scheduled post stays out of public surfaces even once live.
    assert.ok(!(await feed(AFTER)).includes(slug("schedpriv")));
    const map = sitemapEntries(await queries.listVisiblePosts(null, AFTER), "https://example.test").map((e) => e.url);
    assert.ok(map.includes(`https://example.test/writing/${slug("sched")}`));
    // The owner can preview it before then; nobody else can open it.
    assert.ok(await queries.getPostBySlug(slug("sched"), owner));
    assert.equal(await queries.getPostBySlug(slug("sched"), alice), null);
  });

  test("a series lists only the parts the viewer can read, in order, with prev/next", async () => {
    const forAlice = (await queries.getPostBySlug(slug("priv"), alice))!.series!;
    assert.deepEqual(forAlice.parts.map((p) => p.slug), [slug("pub"), slug("priv")]);
    assert.equal(forAlice.index, 1);
    assert.ok(!JSON.stringify(forAlice).includes(title("priv2")), "bob's part leaked to alice");

    const forBob = (await queries.getPostBySlug(slug("pub"), bob))!.series!;
    assert.deepEqual(forBob.parts.map((p) => p.slug), [slug("pub"), slug("priv2")]);

    const forOwner = (await queries.getPostBySlug(slug("priv2"), owner))!.series!;
    assert.deepEqual(forOwner.parts.map((p) => p.slug), [slug("pub"), slug("priv"), slug("priv2")]);
    assert.equal(forOwner.index, 2);

    // Anonymous readers can read one part only, so there is no series to show (and no titles to leak).
    assert.equal((await queries.getPostBySlug(slug("pub"), null))!.series, null);
  });

  test("a project cover is readable exactly when its post is", async () => {
    assert.deepEqual(await queries.mediaAccess(cover("pub"), null), { allowed: true, cacheable: true });
    assert.equal((await queries.mediaAccess(cover("priv"), null)).allowed, false);
    assert.equal((await queries.mediaAccess(cover("priv"), bob)).allowed, false);
    assert.deepEqual(await queries.mediaAccess(cover("priv"), alice), { allowed: true, cacheable: false });
    assert.equal((await queries.mediaAccess(cover("priv"), owner)).allowed, true);
    assert.equal((await queries.getPostBySlug(slug("pub"), null))!.project?.cover, cover("pub"));
  });

  test("an image in the site copy is public, and only while the copy shows it", async () => {
    const db = getDb();
    const [saved] = await db.select({ about: siteContent.about }).from(siteContent);
    const img = `/media/2026-01/${run}-site.png`;
    const about = { type: "doc", content: [{ type: "image", attrs: { src: img, alt: "" } }] };
    assert.equal((await queries.mediaAccess(img, null)).allowed, false);
    await db.insert(siteContent).values({ id: true, about }).onConflictDoUpdate({ target: siteContent.id, set: { about } });
    try {
      assert.deepEqual(await queries.mediaAccess(img, null), { allowed: true, cacheable: true });
    } finally {
      if (saved) await db.update(siteContent).set({ about: saved.about });
      else await db.delete(siteContent);
    }
    assert.equal((await queries.mediaAccess(img, null)).allowed, false);
  });
});
