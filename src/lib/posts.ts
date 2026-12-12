import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, inArray, lte, ne, notExists, or, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { cache } from "react";
import type { Post, SeriesNav } from "@/content/types";
import { getDb, likeContains, type Db } from "@/db";
import { postInvites, postTags, posts, series, tags } from "@/db/schema";
import { hasBeats, readingMinutes, type JSONContent } from "@/lib/editor/schema";
import { canReadPost, isLive, type PostStatus } from "@/lib/access";
import { markPublished, recordVersion, type Author } from "@/lib/revisions";
import { isValidSlug, MAX_TAGS, normalizeStack, normalizeTag, normalizeTags, slugify } from "@/lib/slug";
import type { Viewer } from "@/lib/session";
import { siteContentHasImage } from "@/lib/site-content";

export class PostError extends Error {}

/** A post with its text. `modifiedAt`: when readers last saw a change (publishing, or a later edit; see posts.changed_at). */
export type PostFull = Post & { content: JSONContent; modifiedAt: Date };

/** A listed post with full timestamps (feeds, agents). `snippet` is the matching text, hits in **bold**, for a search. */
export type FoundPost = Post & { publishedAt: Date; modifiedAt: Date; snippet?: string };

export type PostQuery = {
  /** Full-text search (web-search syntax: words, "phrases", -exclusions, or). Results by relevance. */
  query?: string;
  tag?: string;
  /** Only posts published or changed after this. Newest change first. */
  since?: Date;
  limit: number;
};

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
  /** Counts reader-visible changes (posts.version); the editor reports which one it shows (markReviewed). */
  version: number;
  /** The version the owner last had open in the admin; equal to `version` when nothing changed since. */
  reviewedVersion: number | null;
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
export function readable(viewer: Viewer | null, now: Date = new Date()): SQL | undefined {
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

/** listVisiblePosts with each post's text (llms-full.txt). */
export async function listVisiblePostsFull(viewer: Viewer | null): Promise<PostFull[]> {
  await connection();
  const rows = await getDb()
    .select({ ...summaryColumns, content: posts.content, changedAt: posts.changedAt })
    .from(posts)
    .where(readable(viewer))
    .orderBy(desc(posts.publishedAt));
  const tagMap = await tagsFor(rows.map((r) => r.id));
  return rows.map((r) => ({ ...toPost(r, tagMap.get(r.id) ?? [], isoDay(r.publishedAt)), content: r.content, modifiedAt: lastChange(r) }));
}

// ts_headline options: two short fragments around the hits, hits in Markdown bold.
const HEADLINE = 'MaxFragments=2, MaxWords=30, MinWords=12, StartSel=**, StopSel=**, FragmentDelimiter=" … "';

/**
 * Live posts the viewer may see (the read rule, see `readable`), filtered by a full-text query, a tag
 * and/or a "changed since" time. Searches `posts.search` (title, then description, then body; see
 * drizzle/0008_posts_search.sql).
 */
export async function findPosts(viewer: Viewer | null, { query, tag, since, limit }: PostQuery, now?: Date): Promise<FoundPost[]> {
  await connection();
  const db = getDb();
  const tsq = query ? sql`websearch_to_tsquery('english', ${query})` : undefined;
  const modified = sql<Date>`greatest(${posts.publishedAt}, ${posts.changedAt})`.mapWith(posts.changedAt);
  const tagFilter =
    tag === undefined
      ? undefined
      : inArray(
          posts.id,
          db.select({ id: postTags.postId }).from(postTags).innerJoin(tags, eq(tags.id, postTags.tagId)).where(eq(tags.name, normalizeTag(tag))),
        );
  const rows = await db
    .select({
      ...summaryColumns,
      modifiedAt: modified,
      snippet: tsq ? sql<string>`ts_headline('english', post_search_text(${posts.content}), ${tsq}, ${HEADLINE})` : sql<null>`null`,
    })
    .from(posts)
    .where(and(readable(viewer, now ?? new Date()), tsq && sql`"posts"."search" @@ ${tsq}`, since && sql`${modified} > ${since.toISOString()}`, tagFilter))
    .orderBy(tsq ? desc(sql`ts_rank_cd("posts"."search", ${tsq})`) : since ? desc(modified) : desc(posts.publishedAt), desc(posts.publishedAt))
    .limit(limit);
  const tagMap = await tagsFor(rows.map((r) => r.id));
  return rows.map((r) => ({
    ...toPost(r, tagMap.get(r.id) ?? [], isoDay(r.publishedAt)),
    publishedAt: r.publishedAt ?? r.modifiedAt,
    modifiedAt: r.modifiedAt,
    ...(r.snippet ? { snippet: r.snippet } : {}),
  }));
}

/** max(published_at, changed_at): edits made before a post went live are not changes readers saw. */
function lastChange(r: { publishedAt: Date | null; changedAt: Date }): Date {
  return r.publishedAt && r.publishedAt > r.changedAt ? r.publishedAt : r.changedAt;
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
    modifiedAt: lastChange(r),
    status: r.status,
    publishAt: r.publishAt,
    series: await seriesNavFor(r, viewer),
  };
});

/**
 * The id of the post at `slug` when the viewer may read it (see canReadPost), plus whether it is live
 * and its visibility. A cheap check for surfaces that need the read rule but not the post itself (comments).
 */
export async function readablePost(
  slug: string,
  viewer: Viewer | null,
  now: Date = new Date(),
): Promise<{ id: string; live: boolean; visibility: "public" | "private" } | null> {
  const [r] = await getDb()
    .select({ id: posts.id, status: posts.status, visibility: posts.visibility, publishAt: posts.publishAt })
    .from(posts)
    .where(eq(posts.slug, slug))
    .limit(1);
  if (!r || !canReadPost(r, viewer, r.visibility === "private" ? await invitesFor(r.id) : [], now)) return null;
  return { id: r.id, live: isLive(r, now), visibility: r.visibility };
}

/** The slug of the post with this id when the viewer may read it (see canReadPost); null otherwise, missing or not. */
export async function readableSlugById(id: string, viewer: Viewer | null, now: Date = new Date()): Promise<string | null> {
  const [r] = await getDb()
    .select({ slug: posts.slug, status: posts.status, visibility: posts.visibility, publishAt: posts.publishAt })
    .from(posts)
    .where(eq(posts.id, id))
    .limit(1);
  if (!r || !canReadPost(r, viewer, r.visibility === "private" ? await invitesFor(id) : [], now)) return null;
  return r.slug;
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
    version: r.version,
    reviewedVersion: r.reviewedVersion,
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
  /** Who wrote this text: the owner typing (default) or an accepted assistant edit (see lib/revisions.ts). */
  author?: Author;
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

/*
 * The owner's changes in the admin apply only to the version on their screen: posts.reviewed_version
 * says which one that is (the editor reports it when it opens, see markReviewed, and every admin change
 * moves it along). An agent's edit in between moves `version` past it, so a stale editor cannot
 * overwrite the agent's work, and the owner cannot publish text they have not seen.
 */
const CHANGED_ELSEWHERE = "This post changed after you opened it (an agent edited it?). Reload the page to see the latest version.";
const onScreen = (id: string) => and(eq(posts.id, id), eq(posts.reviewedVersion, posts.version));

async function notOnScreen(id: string): Promise<never> {
  const [r] = await getDb().select({ id: posts.id }).from(posts).where(eq(posts.id, id)).limit(1);
  throw new PostError(r ? CHANGED_ELSEWHERE : "Post not found.");
}

/** After an admin change: the owner now has the resulting version in front of them. */
async function keepOnScreen(db: Pick<Db, "update">, id: string) {
  await db.update(posts).set({ reviewedVersion: sql`${posts.version}` }).where(eq(posts.id, id));
}

/** The editor shows `version`: record that the owner has seen it. False when the post has moved on since. */
export async function markReviewed(id: string, version: number): Promise<boolean> {
  const rows = await getDb()
    .update(posts)
    .set({ reviewedVersion: version })
    .where(and(eq(posts.id, id), eq(posts.version, version)))
    .returning({ id: posts.id });
  return rows.length > 0;
}

async function replaceTags(db: Pick<Db, "delete" | "insert" | "select">, id: string, tagNames: string[]) {
  await db.delete(postTags).where(eq(postTags.postId, id));
  if (tagNames.length === 0) return;
  await db.insert(tags).values(tagNames.map((name) => ({ name }))).onConflictDoNothing();
  const tagRows = await db.select({ id: tags.id }).from(tags).where(inArray(tags.name, tagNames));
  await db.insert(postTags).values(tagRows.map((t) => ({ postId: id, tagId: t.id })));
}

const BEATS_LEFT = "Remove the outline notes (the dashed boxes) first: they belong in drafts only.";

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

  // Outline notes are drafts-only: in a live post their text would reach search (see `beat` in lib/editor/schema.ts).
  if (hasBeats(input.content)) {
    const [current] = await getDb().select({ status: posts.status }).from(posts).where(eq(posts.id, id)).limit(1);
    if (current && current.status !== "draft") throw new PostError(BEATS_LEFT);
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
      .where(onScreen(id))
      .returning({ slug: posts.slug });
    if (!updated) return notOnScreen(id);

    await replaceTags(tx, id, tagNames);
    await tx.delete(postInvites).where(eq(postInvites.postId, id));
    if (invites.length) await tx.insert(postInvites).values(invites.map((email) => ({ postId: id, email })));
    await keepOnScreen(tx, id);
    await recordVersion(tx, id, input.author ?? "human", { reason: "edit" });
    return updated;
  });
  return row;
}

async function loadForPublishing(id: string) {
  const [current] = await getDb().select().from(posts).where(eq(posts.id, id)).limit(1);
  if (!current) throw new PostError("Post not found.");
  if (!current.title.trim()) throw new PostError("Add a title before publishing.");
  if (hasBeats(current.content)) throw new PostError(BEATS_LEFT);
  // A post still on its auto-generated slug gets a slug from its title on first publish.
  const slug = current.slug.startsWith("untitled-") ? await uniqueSlug(slugify(current.title), id) : current.slug;
  return { current, slug };
}

/** Publishes from the admin: only the version the owner has open (see onScreen). */
export async function publishPost(id: string): Promise<{ slug: string; publishedAt: Date }> {
  const r = await publish(id, onScreen(id));
  await keepOnScreen(getDb(), id);
  return r;
}

async function publish(id: string, guard: SQL | undefined): Promise<{ slug: string; publishedAt: Date }> {
  const { current, slug } = await loadForPublishing(id);
  // A scheduled post published early is dated now; one already live keeps its scheduled date.
  const publishedAt = current.status === "scheduled" ? (isLive(current) ? current.publishAt! : new Date()) : (current.publishedAt ?? new Date());
  const [row] = await getDb()
    .update(posts)
    .set({ status: "published", slug, publishedAt, publishAt: null, updatedAt: new Date() })
    .where(guard)
    .returning({ slug: posts.slug, publishedAt: posts.publishedAt });
  if (!row) return notOnScreen(id);
  await markPublished(getDb(), id);
  return { slug: row.slug, publishedAt: row.publishedAt! };
}

/** Schedules the post to go live at `at` (must be in the future). Its listed date becomes `at`. */
export async function schedulePost(id: string, at: Date, now: Date = new Date()): Promise<{ slug: string; publishAt: Date }> {
  if (at.getTime() <= now.getTime()) throw new PostError("Pick a time in the future.");
  const { slug } = await loadForPublishing(id);
  const [row] = await getDb()
    .update(posts)
    .set({ status: "scheduled", slug, publishAt: at, publishedAt: at, updatedAt: new Date() })
    .where(onScreen(id))
    .returning({ id: posts.id });
  if (!row) return notOnScreen(id);
  await keepOnScreen(getDb(), id);
  await markPublished(getDb(), id);
  return { slug, publishAt: at };
}

export async function unpublishPost(id: string) {
  const [row] = await getDb().update(posts).set({ status: "draft", publishAt: null, updatedAt: new Date() }).where(onScreen(id)).returning({ id: posts.id });
  if (!row) return notOnScreen(id);
  await keepOnScreen(getDb(), id);
}

export async function deletePost(id: string) {
  await getDb().delete(posts).where(eq(posts.id, id));
}

/* ------------------------------ agent drafting ----------------------------- */
// The owner's agent, through MCP (app/mcp). Callers MUST have verified an owner token with the write
// scope. Agents change drafts only: a live post's text is what readers see, so it stays the admin's.
// The exception is tagging (changeAgentTags, renameTag), allowed on any post.

export type DraftSummary = { id: string; title: string; description: string; updatedAt: Date; version: number; reviewed: boolean };

export type DraftText = { title: string; description: string; content: JSONContent; tags: string[] };

export async function listDrafts(): Promise<DraftSummary[]> {
  await connection();
  const rows = await getDb()
    .select({ id: posts.id, title: posts.title, description: posts.description, updatedAt: posts.updatedAt, version: posts.version, reviewedVersion: posts.reviewedVersion })
    .from(posts)
    .where(eq(posts.status, "draft"))
    .orderBy(desc(posts.updatedAt));
  return rows.map(({ reviewedVersion, ...r }) => ({ ...r, reviewed: reviewedVersion === r.version }));
}

export async function createAgentDraft(text: DraftText): Promise<{ id: string; version: number }> {
  return getDb().transaction(async (tx) => {
    const [row] = await tx
      .insert(posts)
      .values({
        slug: `untitled-${randomBytes(3).toString("hex")}`,
        title: text.title.trim().slice(0, 200),
        description: text.description.trim().slice(0, 400),
        content: text.content,
        minutes: readingMinutes(text.content),
      })
      .returning({ id: posts.id, version: posts.version });
    await replaceTags(tx, row.id, normalizeTags(text.tags));
    await recordVersion(tx, row.id, "agent", { reason: "mcp" });
    return row;
  });
}

/**
 * Replaces the given parts of a draft, only if it is still at `baseVersion` (what the agent read), so
 * it never overwrites changes it has not seen. The text before the edit is kept in the history.
 * Visibility changes like any other field: making a draft private moves its version, so it needs the
 * owner's look again before an agent may publish it.
 */
export async function updateAgentDraft(
  id: string,
  baseVersion: number,
  text: Partial<DraftText> & { visibility?: "public" | "private" },
): Promise<{ version: number }> {
  const [current] = await getDb().select({ status: posts.status, version: posts.version }).from(posts).where(eq(posts.id, id)).limit(1);
  if (!current) throw new PostError("No post with that id.");
  if (current.status !== "draft") throw new PostError("That post is not a draft. Agents edit drafts only; unpublish it in the admin first.");
  if (current.version !== baseVersion) throw new PostError(`The draft changed since you read it (it is at version ${current.version} now). Read it again, then redo the edit.`);
  return getDb().transaction(async (tx) => {
    await recordVersion(tx, id, "human"); // what the owner had, kept as it was
    const [row] = await tx
      .update(posts)
      .set({
        ...(text.title === undefined ? {} : { title: text.title.trim().slice(0, 200) }),
        ...(text.description === undefined ? {} : { description: text.description.trim().slice(0, 400) }),
        ...(text.content === undefined ? {} : { content: text.content, minutes: readingMinutes(text.content) }),
        ...(text.visibility === undefined ? {} : { visibility: text.visibility }),
        updatedAt: new Date(),
      })
      .where(and(eq(posts.id, id), eq(posts.status, "draft"), eq(posts.version, baseVersion)))
      .returning({ version: posts.version });
    if (!row) throw new PostError("The draft changed while you were editing it. Read it again, then redo the edit.");
    if (text.tags) await replaceTags(tx, id, normalizeTags(text.tags));
    await recordVersion(tx, id, "agent", { reason: "mcp" });
    return row;
  });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Adds and/or removes tags on any post, draft or live (`ref`: its id or slug); other tags stay. Tags
 * live in their own table, so they do not move `version`; the owner's review is cleared instead, which
 * keeps the two guards honest: an editor tab opened before this cannot save over the change, and a
 * reviewed draft needs another look before an agent publishes it. A removed tag no post uses any more
 * is deleted, so it stops showing up in suggestions. Returns the post's slug and all its tags.
 */
export async function changeAgentTags(
  ref: string,
  { add = [], remove = [] }: { add?: string[]; remove?: string[] },
): Promise<{ id: string; slug: string; status: PostStatus; tags: string[] }> {
  const [post] = await getDb()
    .select({ id: posts.id, slug: posts.slug, status: posts.status })
    .from(posts)
    .where(UUID_RE.test(ref) ? eq(posts.id, ref) : eq(posts.slug, ref))
    .limit(1);
  if (!post) throw new PostError("No post with that id or slug.");
  const existing = (await tagsFor([post.id])).get(post.id) ?? [];
  const removed = new Set(remove.map(normalizeTag));
  const next = [...new Set([...existing, ...add.map(normalizeTag)])].filter((t) => t && !removed.has(t)).sort();
  if (next.join() === existing.join()) return { ...post, tags: existing };
  if (next.length > MAX_TAGS) throw new PostError(`A post can have at most ${MAX_TAGS} tags; this one has ${existing.length} (${existing.join(", ")}).`);
  await getDb().transaction(async (tx) => {
    await replaceTags(tx, post.id, next);
    await tx.update(posts).set({ reviewedVersion: null, updatedAt: new Date() }).where(eq(posts.id, post.id));
    await deleteUnusedTags(tx, existing.filter((t) => !next.includes(t)));
  });
  return { ...post, tags: next };
}

async function deleteUnusedTags(db: Pick<Db, "delete" | "select">, names: string[]) {
  if (names.length === 0) return;
  await db.delete(tags).where(and(inArray(tags.name, names), notExists(db.select({ x: postTags.tagId }).from(postTags).where(eq(postTags.tagId, tags.id)))));
}

export type TagUsage = { name: string; published: number; drafts: number };

/** Every tag in use and how many posts carry it (published or scheduled, and drafts), for tidying tags. Owner only. */
export async function listTagUsage(): Promise<TagUsage[]> {
  await connection();
  const live = or(eq(posts.status, "published"), eq(posts.status, "scheduled"));
  return getDb()
    .select({
      name: tags.name,
      published: sql<number>`count(*) filter (where ${live})`.mapWith(Number),
      drafts: sql<number>`count(*) filter (where not (${live}))`.mapWith(Number),
    })
    .from(tags)
    .innerJoin(postTags, eq(postTags.tagId, tags.id))
    .innerJoin(posts, eq(posts.id, postTags.postId))
    .groupBy(tags.name)
    .orderBy(tags.name);
}

/**
 * Renames a tag on every post that has it, merging into `to` when that tag exists already (a post with
 * both keeps one). Clears the owner's review of each post it touches, like changeAgentTags. Returns how
 * many posts changed.
 */
export async function renameTag(from: string, to: string): Promise<{ from: string; to: string; posts: number }> {
  const [a, b] = [normalizeTag(from), normalizeTag(to)];
  if (!a || !b) throw new PostError("Give both tags as words (letters, numbers, hyphens).");
  const [source] = await getDb().select({ id: tags.id }).from(tags).where(eq(tags.name, a)).limit(1);
  if (!source) throw new PostError(`There is no tag "${a}".`);
  if (a === b) return { from: a, to: b, posts: 0 };
  return getDb().transaction(async (tx) => {
    const tagged = await tx.select({ postId: postTags.postId }).from(postTags).where(eq(postTags.tagId, source.id));
    const ids = tagged.map((r) => r.postId);
    await tx.insert(tags).values({ name: b }).onConflictDoNothing();
    const [target] = await tx.select({ id: tags.id }).from(tags).where(eq(tags.name, b)).limit(1);
    if (ids.length) {
      await tx.insert(postTags).values(ids.map((postId) => ({ postId, tagId: target.id }))).onConflictDoNothing();
      await tx.update(posts).set({ reviewedVersion: null, updatedAt: new Date() }).where(inArray(posts.id, ids));
    }
    await tx.delete(tags).where(eq(tags.id, source.id)); // post_tags rows go with it (on delete cascade)
    return { from: a, to: b, posts: ids.length };
  });
}

const NOT_REVIEWED = "Not reviewed yet: the owner must open this exact version in the admin editor (see adminUrl) before it can be published. Any edit after that needs another look.";

/** Publishes a draft for the owner's agent: only the exact version the owner last had open in the admin. */
export async function publishReviewedDraft(id: string): Promise<{ slug: string; publishedAt: Date }> {
  const [current] = await getDb()
    .select({ status: posts.status, version: posts.version, reviewedVersion: posts.reviewedVersion })
    .from(posts)
    .where(eq(posts.id, id))
    .limit(1);
  if (!current) throw new PostError("No post with that id.");
  if (current.status !== "draft") throw new PostError("That post is not a draft.");
  if (current.reviewedVersion !== current.version) throw new PostError(NOT_REVIEWED);
  return publish(id, and(onScreen(id), eq(posts.status, "draft"))).catch((e: unknown) => {
    throw e instanceof PostError && e.message === CHANGED_ELSEWHERE ? new PostError(NOT_REVIEWED) : e;
  });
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
