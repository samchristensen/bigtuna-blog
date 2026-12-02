import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { connection } from "next/server";
import type { Post } from "@/content/types";
import { getDb } from "@/db";
import { postTags, posts, tags } from "@/db/schema";
import { readingMinutes, type JSONContent } from "@/lib/editor/schema";
import { isValidSlug, normalizeTags, slugify } from "@/lib/slug";

export class PostError extends Error {}

export type PostFull = Post & { content: JSONContent };

export type AdminPost = {
  id: string;
  slug: string;
  title: string;
  description: string;
  content: JSONContent;
  status: "draft" | "published";
  visibility: "public" | "private";
  publishedAt: Date | null;
  tags: string[];
  updatedAt: Date;
};

export type AdminPostSummary = Omit<AdminPost, "content" | "description">;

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

/** Published, public posts, newest first. Never includes drafts or private posts. */
export async function listPublishedPosts(): Promise<Post[]> {
  await connection();
  const rows = await getDb()
    .select()
    .from(posts)
    .where(and(eq(posts.status, "published"), eq(posts.visibility, "public")))
    .orderBy(desc(posts.publishedAt));
  const tagMap = await tagsFor(rows.map((r) => r.id));
  return rows.map((r) => ({
    slug: r.slug,
    title: r.title,
    description: r.description,
    date: isoDay(r.publishedAt),
    tags: tagMap.get(r.id) ?? [],
    visibility: r.visibility,
    minutes: r.minutes,
  }));
}

/**
 * One post by slug. Anonymous viewers only get published public posts; the owner can read anything
 * (drafts and private posts), which is how previews work. Phase 3 extends this with invited readers.
 */
export async function getPostBySlug(slug: string, opts: { owner: boolean }): Promise<(PostFull & { status: "draft" | "published" }) | null> {
  await connection();
  const [r] = await getDb().select().from(posts).where(eq(posts.slug, slug)).limit(1);
  if (!r) return null;
  if (!opts.owner && !(r.status === "published" && r.visibility === "public")) return null;
  const tagMap = await tagsFor([r.id]);
  return {
    slug: r.slug,
    title: r.title,
    description: r.description,
    date: isoDay(r.publishedAt ?? r.createdAt),
    tags: tagMap.get(r.id) ?? [],
    visibility: r.visibility,
    minutes: r.minutes,
    content: r.content,
    status: r.status,
  };
}

/* ---------------------------------- admin --------------------------------- */
// Callers MUST have verified the owner (requireOwner / assertOwner) before using anything below.

export async function listAllPosts(): Promise<AdminPostSummary[]> {
  await connection();
  const rows = await getDb().select().from(posts).orderBy(desc(posts.updatedAt));
  const tagMap = await tagsFor(rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    status: r.status,
    visibility: r.visibility,
    publishedAt: r.publishedAt,
    updatedAt: r.updatedAt,
    tags: tagMap.get(r.id) ?? [],
  }));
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
    tags: tagMap.get(r.id) ?? [],
    updatedAt: r.updatedAt,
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
};

async function setTags(postId: string, names: string[]) {
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.delete(postTags).where(eq(postTags.postId, postId));
    if (names.length === 0) return;
    await tx.insert(tags).values(names.map((name) => ({ name }))).onConflictDoNothing();
    const rows = await tx.select({ id: tags.id }).from(tags).where(inArray(tags.name, names));
    await tx.insert(postTags).values(rows.map((t) => ({ postId, tagId: t.id })));
  });
}

/** Persists an editor save. Throws PostError for user-fixable problems (bad or taken slug). */
export async function savePost(id: string, input: PostInput): Promise<{ slug: string; updatedAt: Date }> {
  const slug = input.slug.trim();
  if (!isValidSlug(slug)) throw new PostError("Slug may only contain lowercase letters, numbers and hyphens.");
  const clash = await getDb()
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.slug, slug), ne(posts.id, id)))
    .limit(1);
  if (clash.length) throw new PostError("That slug is already used by another post.");

  const [row] = await getDb()
    .update(posts)
    .set({
      title: input.title.trim().slice(0, 200),
      description: input.description.trim().slice(0, 400),
      content: input.content,
      slug,
      visibility: input.visibility,
      minutes: readingMinutes(input.content),
      updatedAt: new Date(),
    })
    .where(eq(posts.id, id))
    .returning({ slug: posts.slug, updatedAt: posts.updatedAt });
  if (!row) throw new PostError("Post not found.");
  await setTags(id, normalizeTags(input.tags));
  return row;
}

export async function publishPost(id: string): Promise<{ slug: string; publishedAt: Date }> {
  const db = getDb();
  const [current] = await db.select().from(posts).where(eq(posts.id, id)).limit(1);
  if (!current) throw new PostError("Post not found.");
  if (!current.title.trim()) throw new PostError("Add a title before publishing.");

  // A post still on its auto-generated slug gets a slug from its title on first publish.
  const slug = current.slug.startsWith("untitled-") ? await uniqueSlug(slugify(current.title), id) : current.slug;
  const [row] = await db
    .update(posts)
    .set({ status: "published", slug, publishedAt: current.publishedAt ?? new Date(), updatedAt: new Date() })
    .where(eq(posts.id, id))
    .returning({ slug: posts.slug, publishedAt: posts.publishedAt });
  return { slug: row.slug, publishedAt: row.publishedAt! };
}

export async function unpublishPost(id: string) {
  await getDb().update(posts).set({ status: "draft", updatedAt: new Date() }).where(eq(posts.id, id));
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
