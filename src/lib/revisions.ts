import "server-only";
import { and, desc, eq, notInArray } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db";
import { postRevisions, posts } from "@/db/schema";
import { readingMinutes, type JSONContent } from "@/lib/editor/schema";

/**
 * Revision history for the owner. A revision is a copy of a post's title, description and content.
 * Callers MUST have verified the owner before using anything here.
 */

export const KEEP_REVISIONS = 50;
/** Autosaves create at most one revision per this many minutes, and only when the text changed. */
const AUTOSAVE_EVERY_MINUTES = 5;

export type RevisionReason = "autosave" | "publish" | "unpublish" | "schedule" | "before restore";
export type RevisionSummary = { id: string; reason: string; title: string; createdAt: Date };
export type Revision = RevisionSummary & { description: string; content: JSONContent };
export type RevisionText = { title: string; description: string; content: JSONContent };

/**
 * Copies the post's current text into a revision. `force` (publish, unpublish, schedule, restore)
 * always records; an autosave records only when the latest revision is older than five minutes and
 * differs. Keeps the newest KEEP_REVISIONS per post.
 */
export async function snapshotRevision(postId: string, reason: RevisionReason, { force = false } = {}) {
  const db = getDb();
  const [post] = await db
    .select({ title: posts.title, description: posts.description, content: posts.content })
    .from(posts)
    .where(eq(posts.id, postId))
    .limit(1);
  if (!post) return;
  if (!force) {
    const [latest] = await db
      .select({ title: postRevisions.title, description: postRevisions.description, content: postRevisions.content, createdAt: postRevisions.createdAt })
      .from(postRevisions)
      .where(eq(postRevisions.postId, postId))
      .orderBy(desc(postRevisions.createdAt))
      .limit(1);
    if (latest) {
      if (Date.now() - latest.createdAt.getTime() < AUTOSAVE_EVERY_MINUTES * 60_000) return;
      // Both sides come back from jsonb, so key order is normalized and string equality is exact.
      const same = latest.title === post.title && latest.description === post.description && JSON.stringify(latest.content) === JSON.stringify(post.content);
      if (same) return;
    } else if (!post.title && isEmptyDoc(post.content)) {
      return; // nothing worth keeping in a brand-new post
    }
  }
  await db.insert(postRevisions).values({ postId, reason, ...post });
  const keep = db
    .select({ id: postRevisions.id })
    .from(postRevisions)
    .where(eq(postRevisions.postId, postId))
    .orderBy(desc(postRevisions.createdAt))
    .limit(KEEP_REVISIONS);
  await db.delete(postRevisions).where(and(eq(postRevisions.postId, postId), notInArray(postRevisions.id, keep)));
}

const isEmptyDoc = (doc: JSONContent) => !doc.content?.some((n) => n.type !== "paragraph" || (n.content?.length ?? 0) > 0);

export async function listRevisions(postId: string): Promise<RevisionSummary[]> {
  await connection();
  return getDb()
    .select({ id: postRevisions.id, reason: postRevisions.reason, title: postRevisions.title, createdAt: postRevisions.createdAt })
    .from(postRevisions)
    .where(eq(postRevisions.postId, postId))
    .orderBy(desc(postRevisions.createdAt));
}

export async function getRevision(postId: string, revisionId: string): Promise<Revision | null> {
  await connection();
  const [r] = await getDb()
    .select()
    .from(postRevisions)
    .where(and(eq(postRevisions.id, revisionId), eq(postRevisions.postId, postId)))
    .limit(1);
  return r ? { id: r.id, reason: r.reason, title: r.title, createdAt: r.createdAt, description: r.description, content: r.content } : null;
}

/**
 * Puts validated revision text back on the post, after recording the current text as a
 * "before restore" revision so a restore can itself be undone.
 */
export async function restoreRevision(postId: string, text: RevisionText): Promise<{ updatedAt: Date }> {
  await snapshotRevision(postId, "before restore", { force: true });
  const [row] = await getDb()
    .update(posts)
    .set({ ...text, minutes: readingMinutes(text.content), updatedAt: new Date() })
    .where(eq(posts.id, postId))
    .returning({ updatedAt: posts.updatedAt });
  return row;
}

