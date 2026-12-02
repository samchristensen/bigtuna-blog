import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, inArray, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { cache } from "react";
import type { Post, SeriesNav } from "@/content/types";
import { getDb, likeContains } from "@/db";
import { postInvites, postTags, posts, series, tags } from "@/db/schema";
import { readingMinutes, type JSONContent } from "@/lib/editor/schema";
import { canReadPost, isLive, type PostStatus } from "@/lib/access";
import { snapshotRevision } from "@/lib/revisions";
import { isValidSlug, normalizeStack, normalizeTags, slugify } from "@/lib/slug";
import type { Viewer } from "@/lib/session";
import { siteContentHasImage } from "@/lib/site-content";

export class PostError extends Error {}

export type PostFull = Post & { content: JSONContent };

export type PostWithSeries = PostFull & {
  id: string;
  status: PostStatus;
  /** Set while the post is scheduled (it may already be live). */
  publishAt: Date | null;
  series: SeriesNav | null;
};

export type AdminSeries = { id: string; title: string; /** Posts in it, any status. */ count: number };

export type AdminPost = {
  id: string;
  slug: string;
  title: string;
  description: string;
  content: JSONContent;
  status: PostStatus;
  visibility: "public" | "private";
  publishedAt: Date | null;
  publishAt: Date | null;
  tags: string[];
  updatedAt: Date;
  /** Lowercase emails invited to read this post while it is private. */
  invites: string[];
  isProject: boolean;
  repoUrl: string | null;
  liveUrl: string | null;
  stack: string[];
  coverImage: string | null;
  seriesId: string | null;
  seriesPosition: number | null;
};

export type AdminPostSummary = Pick<AdminPost, "id" | "slug" | "title" | "status" | "visibility" | "publishAt" | "tags" | "updatedAt">;

const isoDay = (d: Date | null) => (d ?? new Date(0)).toISOString().slice(0, 10);

async function tagsFor(postIds: string[]) {
  const map = new Map<string, string[]>();
  if (postIds.length === 0) return map;
  const rows = await getDb()
    .select({ postId: postTags.postId, name: tags.name })
    .from(postTags)
    .innerJoin(tags, eq(tags.id, postTags.tagId))
    .where(inArray(postTags.postId, postIds))
    .orderBy(tags.name);
  for (const r of rows) map.set(r.postId, [...(map.get(r.postId) ?? []), r.name]);
  return map;
}

async function uniqueSlug(base: string, excludeId?: string) {
  const root = base || `post-${randomBytes(3).toString("hex")}`;
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? root : `${root.slice(0, 76)}-${n}`;
    const taken = await getDb()
      .select({ id: posts.id })
      .from(posts)
      .where(excludeId ? and(eq(posts.slug, candidate), ne(posts.id, excludeId)) : eq(posts.slug, candidate))
      .limit(1);
    if (taken.length === 0) return candidate;
  }
}

/* --------------------------------- public --------------------------------- */

/**
 * SQL form of canReadPost for live posts (isLive: published, or scheduled and due at `now`): the
 * live posts this viewer may see. Anonymous: public only. Invited readers: public plus the private
 * posts they are invited to. Owner: all. Every listing (feed, sitemap, series) builds on this;
 * public-surfaces.test.ts pins it to access.ts.
 */
function readable(viewer: Viewer | null, now: Date = new Date()): SQL | undefined {
  const db = getDb();
  const visible = viewer?.isOwner
    ? undefined
    : viewer
      ? or(
          eq(posts.visibility, "public"),
          inArray(posts.id, db.select({ id: postInvites.postId }).from(postInvites).where(eq(postInvites.email, viewer.email.toLowerCase()))),
        )
      : eq(posts.visibility, "public");
  const live = or(eq(posts.status, "published"), and(eq(posts.status, "scheduled"), lte(posts.publishAt, now)));
  return and(live, visible);
}

/** The columns a post listing needs: everything but the (large) content. */
const summaryColumns = {
  id: posts.id,
  slug: posts.slug,
  title: posts.title,
  description: posts.description,
  visibility: posts.visibility,
  minutes: posts.minutes,
  isProject: posts.isProject,
  repoUrl: posts.repoUrl,
  liveUrl: posts.liveUrl,
  stack: posts.stack,
  coverImage: posts.coverImage,
  publishedAt: posts.publishedAt,
};

function toPost(r: Pick<typeof posts.$inferSelect, keyof typeof summaryColumns>, tagNames: string[], date: string): Post {
  return {
    slug: r.slug,
    title: r.title,
    description: r.description,
    date,
    tags: tagNames,
    visibility: r.visibility,
    minutes: r.minutes,
    ...(r.isProject
      ? {
          project: {
            stack: r.stack,
            ...(r.repoUrl ? { repo: r.repoUrl } : {}),
            ...(r.liveUrl ? { live: r.liveUrl } : {}),
            ...(r.coverImage ? { cover: r.coverImage } : {}),
          },
        }
      : {}),
  };
}

/** Live posts the viewer may see, newest first. Never drafts or posts scheduled for later. See `readable`. */
export async function listVisiblePosts(viewer: Viewer | null, now?: Date): Promise<Post[]> {
  // The clock is read after connection(): reading it during prerendering is an error under cacheComponents.
  await connection();
  const rows = await getDb().select(summaryColumns).from(posts).where(readable(viewer, now ?? new Date())).orderBy(desc(posts.publishedAt));
  const tagMap = await tagsFor(rows.map((r) => r.id));
  return rows.map((r) => toPost(r, tagMap.get(r.id) ?? [], isoDay(r.publishedAt)));
}

/**
 * The series a post belongs to, listing only the parts this viewer may read (plus the current post,
 * which the caller already verified). Parts they cannot read are absent, so their titles never leak.
 * Null when fewer than two parts are visible: a series of one is not worth showing.
 */
async function seriesNavFor(post: typeof posts.$inferSelect, viewer: Viewer | null): Promise<SeriesNav | null> {
  if (!post.seriesId) return null;
  const db = getDb();
  const [s] = await db.select().from(series).where(eq(series.id, post.seriesId)).limit(1);
  if (!s) return null;
  const parts = await db
    .select({ id: posts.id, slug: posts.slug, title: posts.title })
    .from(posts)
    .where(and(eq(posts.seriesId, s.id), or(eq(posts.id, post.id), readable(viewer))))
    .orderBy(sql`${posts.seriesPosition} asc nulls last`, asc(posts.publishedAt), asc(posts.createdAt));
  if (parts.length < 2) return null;
  return { title: s.title, parts: parts.map(({ slug, title }) => ({ slug, title })), index: parts.findIndex((p) => p.id === post.id) };
}

/**
 * One post by slug, or null when the viewer may not read it (or it does not exist). See canReadPost.
 * Memoized per request: a post page's metadata, OG image and body ask for the same post.
 */
export const getPostBySlug = cache(async (slug: string, viewer: Viewer | null): Promise<PostWithSeries | null> => {
  await connection();
  const [r] = await getDb().select().from(posts).where(eq(posts.slug, slug)).limit(1);
  if (!r) return null;
  if (!canReadPost(r, viewer, r.visibility === "private" ? await invitesFor(r.id) : [])) return null;
  const tagMap = await tagsFor([r.id]);
  return {
    ...toPost(r, tagMap.get(r.id) ?? [], isoDay(r.publishedAt ?? r.createdAt)),
    id: r.id,
    content: r.content,
    status: r.status,
    publishAt: r.publishAt,
    series: await seriesNavFor(r, viewer),
  };
});

/**
 * The id of the post at `slug` when the viewer may read it (see canReadPost), plus whether it is live.
 * A cheap check for surfaces that need the read rule but not the post itself (comments).
 */
export async function readablePost(slug: string, viewer: Viewer | null, now: Date = new Date()): Promise<{ id: string; live: boolean } | null> {
  const [r] = await getDb()
    .select({ id: posts.id, status: posts.status, visibility: posts.visibility, publishAt: posts.publishAt })
    .from(posts)
    .where(eq(posts.slug, slug))
    .limit(1);
  if (!r || !canReadPost(r, viewer, r.visibility === "private" ? await invitesFor(r.id) : [], now)) return null;
  return { id: r.id, live: isLive(r, now) };
}

/**
 * Image access. An image in the site copy (/admin/site) is public. Otherwise an image is readable
 * when any post that contains it (in its content or as its cover) is readable by the viewer; an
 * image nothing contains yet (just uploaded in the editor) is owner-only. `cacheable` is true only
 * for the site copy and public live posts, so shared caches never hold private images.
 */
export async function mediaAccess(url: string, viewer: Viewer | null): Promise<{ allowed: boolean; cacheable: boolean }> {
  await connection();
  if (await siteContentHasImage(url)) return { allowed: true, cacheable: true };
  const holders = await getDb()
    .select({ id: posts.id, status: posts.status, visibility: posts.visibility, publishAt: posts.publishAt })
    .from(posts)
    .where(or(sql`${posts.content}::text like ${likeContains(url)}`, eq(posts.coverImage, url)));
  if (holders.length === 0) return { allowed: !!viewer?.isOwner, cacheable: false };
  const cacheable = holders.some((h) => isLive(h) && h.visibility === "public");
  for (const h of holders) {
    if (canReadPost(h, viewer, h.visibility === "private" ? await invitesFor(h.id) : [])) return { allowed: true, cacheable };
  }
  return { allowed: false, cacheable: false };
}

/* ---------------------------------- admin --------------------------------- */
// Callers MUST have verified the owner (requireOwner / assertOwner) before using anything below.

export async function listAllPosts(): Promise<AdminPostSummary[]> {
  await connection();
  const rows = await getDb()
    .select({
      id: posts.id,
      slug: posts.slug,
      title: posts.title,
      status: posts.status,
      visibility: posts.visibility,
      publishAt: posts.publishAt,
      updatedAt: posts.updatedAt,
    })
    .from(posts)
    .orderBy(desc(posts.updatedAt));
  const tagMap = await tagsFor(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, tags: tagMap.get(r.id) ?? [] }));
}

export async function getPostById(id: string): Promise<AdminPost | null> {
  await connection();
  const [r] = await getDb().select().from(posts).where(eq(posts.id, id)).limit(1);
  if (!r) return null;
  const tagMap = await tagsFor([r.id]);
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    description: r.description,
    content: r.content,
    status: r.status,
    visibility: r.visibility,
    publishedAt: r.publishedAt,
    publishAt: r.publishAt,
    tags: tagMap.get(r.id) ?? [],
    updatedAt: r.updatedAt,
    invites: await invitesFor(r.id),
    isProject: r.isProject,
    repoUrl: r.repoUrl,
    liveUrl: r.liveUrl,
    stack: r.stack,
    coverImage: r.coverImage,
    seriesId: r.seriesId,
    seriesPosition: r.seriesPosition,
  };
}

export async function createDraft(): Promise<string> {
  const [row] = await getDb()
    .insert(posts)
    .values({ slug: `untitled-${randomBytes(3).toString("hex")}` })
    .returning({ id: posts.id });
  return row.id;
}

export type PostInput = {
  title: string;
  description: string;
  content: JSONContent;
  slug: string;
  visibility: "public" | "private";
  tags: string[];
  /** Emails allowed to read the post when it is private. */
  invites: string[];
  isProject: boolean;
  repoUrl: string | null;
  liveUrl: string | null;
  stack: string[];
  coverImage: string | null;
  seriesId: string | null;
  seriesPosition: number | null;
};

async function invitesFor(postId: string): Promise<string[]> {
  const rows = await getDb().select({ email: postInvites.email }).from(postInvites).where(eq(postInvites.postId, postId)).orderBy(postInvites.email);
  return rows.map((r) => r.email);
}

/** Persists an editor save. Throws PostError for user-fixable problems (bad or taken slug). */
export async function savePost(id: string, input: PostInput): Promise<{ slug: string }> {
  const slug = input.slug.trim();
  if (!isValidSlug(slug)) throw new PostError("Slug may only contain lowercase letters, numbers and hyphens.");
  const clash = await getDb()
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.slug, slug), ne(posts.id, id)))
    .limit(1);
  if (clash.length) throw new PostError("That slug is already used by another post.");
  if (input.seriesId) {
    const [found] = await getDb().select({ id: series.id }).from(series).where(eq(series.id, input.seriesId)).limit(1);
    if (!found) throw new PostError("That series no longer exists.");
  }

  const tagNames = normalizeTags(input.tags);
  const invites = [...new Set(input.invites.map((e) => e.trim().toLowerCase()).filter(Boolean))].slice(0, 50);
  // The post, its tags and its reader list change together or not at all.
  const row = await getDb().transaction(async (tx) => {
    const [updated] = await tx
      .update(posts)
      .set({
        title: input.title.trim().slice(0, 200),
        description: input.description.trim().slice(0, 400),
        content: input.content,
        slug,
        visibility: input.visibility,
        minutes: readingMinutes(input.content),
        isProject: input.isProject,
        repoUrl: input.repoUrl,
        liveUrl: input.liveUrl,
        stack: normalizeStack(input.stack),
        coverImage: input.coverImage,
        seriesId: input.seriesId,
        seriesPosition: input.seriesId ? input.seriesPosition : null,
        updatedAt: new Date(),
      })
      .where(eq(posts.id, id))
      .returning({ slug: posts.slug });
    if (!updated) throw new PostError("Post not found.");

    await tx.delete(postTags).where(eq(postTags.postId, id));
    if (tagNames.length) {
      await tx.insert(tags).values(tagNames.map((name) => ({ name }))).onConflictDoNothing();
      const tagRows = await tx.select({ id: tags.id }).from(tags).where(inArray(tags.name, tagNames));
      await tx.insert(postTags).values(tagRows.map((t) => ({ postId: id, tagId: t.id })));
    }

    await tx.delete(postInvites).where(eq(postInvites.postId, id));
    if (invites.length) await tx.insert(postInvites).values(invites.map((email) => ({ postId: id, email })));
    return updated;
  });
  await snapshotRevision(id, "autosave");
  return row;
}

async function loadForPublishing(id: string) {
  const [current] = await getDb().select().from(posts).where(eq(posts.id, id)).limit(1);
  if (!current) throw new PostError("Post not found.");
  if (!current.title.trim()) throw new PostError("Add a title before publishing.");
  // A post still on its auto-generated slug gets a slug from its title on first publish.
  const slug = current.slug.startsWith("untitled-") ? await uniqueSlug(slugify(current.title), id) : current.slug;
  return { current, slug };
}

export async function publishPost(id: string): Promise<{ slug: string; publishedAt: Date }> {
  const { current, slug } = await loadForPublishing(id);
  // A scheduled post published early is dated now; one already live keeps its scheduled date.
  const publishedAt = current.status === "scheduled" ? (isLive(current) ? current.publishAt! : new Date()) : (current.publishedAt ?? new Date());
  const [row] = await getDb()
    .update(posts)
    .set({ status: "published", slug, publishedAt, publishAt: null, updatedAt: new Date() })
    .where(eq(posts.id, id))
    .returning({ slug: posts.slug, publishedAt: posts.publishedAt });
  await snapshotRevision(id, "publish", { force: true });
  return { slug: row.slug, publishedAt: row.publishedAt! };
}

/** Schedules the post to go live at `at` (must be in the future). Its listed date becomes `at`. */
export async function schedulePost(id: string, at: Date, now: Date = new Date()): Promise<{ slug: string; publishAt: Date }> {
  if (at.getTime() <= now.getTime()) throw new PostError("Pick a time in the future.");
  const { slug } = await loadForPublishing(id);
  await getDb().update(posts).set({ status: "scheduled", slug, publishAt: at, publishedAt: at, updatedAt: new Date() }).where(eq(posts.id, id));
  await snapshotRevision(id, "schedule", { force: true });
  return { slug, publishAt: at };
}

export async function unpublishPost(id: string) {
  await getDb().update(posts).set({ status: "draft", publishAt: null, updatedAt: new Date() }).where(eq(posts.id, id));
  await snapshotRevision(id, "unpublish", { force: true });
}

export async function deletePost(id: string) {
  await getDb().delete(posts).where(eq(posts.id, id));
}

/** Every tag name, for suggestions in the admin editor. */
export async function listTagNames(): Promise<string[]> {
  await connection();
  const rows = await getDb().select({ name: tags.name }).from(tags).orderBy(tags.name);
  return rows.map((r) => r.name);
}

/** Every series with its post count, for the admin series picker. */
export async function listSeries(): Promise<AdminSeries[]> {
  await connection();
  const rows = await getDb()
    .select({ id: series.id, title: series.title, count: count(posts.id) })
    .from(series)
    .leftJoin(posts, eq(posts.seriesId, series.id))
    .groupBy(series.id)
    .orderBy(series.title);
  return rows;
}

export async function createSeries(title: string): Promise<AdminSeries> {
  const clean = title.trim().slice(0, 120);
  if (!clean) throw new PostError("Give the series a name.");
  const base = slugify(clean) || `series-${randomBytes(3).toString("hex")}`;
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base.slice(0, 76)}-${n}`;
    const [row] = await getDb().insert(series).values({ slug, title: clean }).onConflictDoNothing().returning();
    if (row) return { id: row.id, title: row.title, count: 0 };
  }
}
