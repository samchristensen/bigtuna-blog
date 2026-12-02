import "server-only";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { connection } from "next/server";
import { COMMENT_MAX_CHARS, COMMENT_NAME_MAX_CHARS } from "@/content/site";
import { getDb } from "@/db";
import { bannedEmails, comments, posts, session, user } from "@/db/schema";
import { readablePost } from "@/lib/posts";
import { hit } from "@/lib/rate-limit";
import type { Viewer } from "@/lib/session";

/**
 * Comments. Who may see them is the post's read rule (readablePost); posting additionally needs a
 * signed-in, unbanned viewer, a live post, and passing the rate limits. Bodies are plain text and are
 * rendered escaped by React, never as HTML.
 */

export class CommentError extends Error {}


export type CommentView = {
  id: string;
  body: string;
  createdAt: Date;
  authorName: string;
  /** The site owner wrote it. */
  byOwner: boolean;
  /** The current viewer wrote it (may delete it). */
  mine: boolean;
  /** Only filled in for the owner, for moderation. */
  authorEmail?: string;
};

const ownerEmail = () => process.env.OWNER_EMAIL?.trim().toLowerCase() ?? "";

/** Display names are free text; collapse whitespace and cap the length. */
export const cleanName = (name: string) => name.replace(/\s+/g, " ").trim().slice(0, COMMENT_NAME_MAX_CHARS);

/** CRLF to LF, trim, and no more than one blank line in a row. */
export const cleanBody = (body: string) =>
  body
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** Comments on the post at `slug`, oldest first, or null when the viewer may not read the post. */
export async function listComments(slug: string, viewer: Viewer | null, now: Date = new Date()): Promise<CommentView[] | null> {
  await connection();
  const post = await readablePost(slug, viewer, now);
  if (!post) return null;
  const rows = await getDb()
    .select({ id: comments.id, body: comments.body, createdAt: comments.createdAt, userId: comments.userId, name: user.name, email: user.email })
    .from(comments)
    .innerJoin(user, eq(user.id, comments.userId))
    .where(and(eq(comments.postId, post.id), isNull(comments.deletedAt)))
    .orderBy(asc(comments.createdAt))
    .limit(500);
  const owner = ownerEmail();
  return rows.map((r) => ({
    id: r.id,
    body: r.body,
    createdAt: r.createdAt,
    authorName: cleanName(r.name) || "Reader",
    byOwner: r.email.toLowerCase() === owner,
    mine: viewer?.id === r.userId,
    ...(viewer?.isOwner ? { authorEmail: r.email } : {}),
  }));
}

export async function isBanned(email: string): Promise<boolean> {
  const rows = await getDb().select({ email: bannedEmails.email }).from(bannedEmails).where(eq(bannedEmails.email, email.trim().toLowerCase())).limit(1);
  return rows.length > 0;
}

/** Per-user and per-IP limits for posting. The owner is exempt. */
export const COMMENT_LIMITS = [
  { scope: "user", limit: 5, windowSeconds: 60 },
  { scope: "user-day", limit: 50, windowSeconds: 86_400 },
  { scope: "ip", limit: 20, windowSeconds: 3_600 },
] as const;

/** Adds a comment. Throws CommentError with a message fit for the reader. */
export async function addComment(
  slug: string,
  viewer: Viewer | null,
  input: { body: string; name?: string },
  ip: string,
): Promise<void> {
  if (!viewer) throw new CommentError("Sign in to comment.");
  if (!viewer.isOwner && (await isBanned(viewer.email))) throw new CommentError("You can't comment here.");
  const post = await readablePost(slug, viewer);
  // Same answer for "missing", "not yours to read" and "not live", so nothing is revealed.
  if (!post || !post.live) throw new CommentError("Comments are closed on this post.");

  const body = cleanBody(input.body);
  if (!body) throw new CommentError("Write something first.");
  if (body.length > COMMENT_MAX_CHARS) throw new CommentError(`Keep it under ${COMMENT_MAX_CHARS} characters.`);
  const name = cleanName(input.name ?? "");
  if (!name && !cleanName(viewer.name)) throw new CommentError("Add the name to show with your comment.");

  if (!viewer.isOwner) {
    for (const { scope, limit, windowSeconds } of COMMENT_LIMITS) {
      const key = `comment:${scope}:${scope === "ip" ? ip : viewer.id}`;
      if (!(await hit(key, limit, windowSeconds))) throw new CommentError("You're commenting a lot. Try again in a little while.");
    }
  }

  const db = getDb();
  if (name && name !== viewer.name) await db.update(user).set({ name, updatedAt: new Date() }).where(eq(user.id, viewer.id));
  await db.insert(comments).values({ postId: post.id, userId: viewer.id, body });
}

/** Soft-deletes a comment: the owner may delete any, a reader only their own. Returns whether it did. */
export async function deleteComment(id: string, viewer: Viewer): Promise<boolean> {
  const mine = viewer.isOwner ? undefined : eq(comments.userId, viewer.id);
  const rows = await getDb()
    .update(comments)
    .set({ deletedAt: new Date() })
    .where(and(eq(comments.id, id), isNull(comments.deletedAt), mine))
    .returning({ id: comments.id });
  return rows.length > 0;
}

/* ---------------------------------- owner --------------------------------- */
// Callers MUST have verified the owner before using anything below.

/** Bans the author of a comment: blocks their email, hides all their comments, ends their sessions. */
export async function banCommentAuthor(commentId: string): Promise<string | null> {
  const db = getDb();
  const [author] = await db
    .select({ id: user.id, email: user.email })
    .from(comments)
    .innerJoin(user, eq(user.id, comments.userId))
    .where(eq(comments.id, commentId))
    .limit(1);
  if (!author || author.email.toLowerCase() === ownerEmail()) return null;
  const email = author.email.toLowerCase();
  await db.insert(bannedEmails).values({ email }).onConflictDoNothing();
  await db.update(comments).set({ deletedAt: new Date() }).where(and(eq(comments.userId, author.id), isNull(comments.deletedAt)));
  await db.delete(session).where(eq(session.userId, author.id));
  return email;
}

export async function unbanEmail(email: string) {
  await getDb().delete(bannedEmails).where(eq(bannedEmails.email, email.trim().toLowerCase()));
}

export type AdminComment = { id: string; body: string; createdAt: Date; authorName: string; authorEmail: string; postTitle: string; postSlug: string };

/** The newest comments across all posts, for /admin/comments. */
export async function listRecentComments(limit = 100): Promise<AdminComment[]> {
  await connection();
  const rows = await getDb()
    .select({
      id: comments.id,
      body: comments.body,
      createdAt: comments.createdAt,
      authorName: user.name,
      authorEmail: user.email,
      postTitle: posts.title,
      postSlug: posts.slug,
    })
    .from(comments)
    .innerJoin(user, eq(user.id, comments.userId))
    .innerJoin(posts, eq(posts.id, comments.postId))
    .where(isNull(comments.deletedAt))
    .orderBy(desc(comments.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, authorName: cleanName(r.authorName) || "Reader" }));
}

export async function listBannedEmails(): Promise<{ email: string; createdAt: Date }[]> {
  await connection();
  return getDb().select().from(bannedEmails).orderBy(desc(bannedEmails.createdAt));
}
