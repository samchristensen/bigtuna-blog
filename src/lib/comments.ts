import "server-only";
import { and, asc, desc, eq, exists, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { COMMENT_MAX_CHARS, COMMENT_NAME_MAX_CHARS } from "@/content/site";
import { getDb } from "@/db";
import { bannedEmails, commentGroups, comments, people, peopleGroupMembers, posts, session, user } from "@/db/schema";
import { disconnect } from "@/lib/connections";
import { appMetrics } from "@/lib/metrics";
import { isOwnerEmail } from "@/lib/owner";
import { isBanned } from "@/lib/people";
import { readablePost } from "@/lib/posts";
import { hit } from "@/lib/rate-limit";
import { assertOwner } from "@/lib/session";
import type { Viewer } from "@/lib/session";

/**
 * Comments. Who may see them is the post's read rule (readablePost); posting additionally needs a
 * signed-in address that is not banned, a live post, and passing the rate limits.
 * Bodies are plain text and are rendered escaped by React, never as HTML.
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
  /** Owner only: hidden from the public (see `restricted` in the schema), and the groups that still see it. */
  restricted?: boolean;
  groupIds?: string[];
};

/**
 * The read rule for one comment, as SQL: a restricted comment is seen by the owner, its author (who is
 * never told it is hidden), and members of the groups it was shared with. Everything that lists other
 * people's comments to a non-owner must include this.
 */
export function commentVisibleTo(viewer: Viewer | null): SQL | undefined {
  if (viewer?.isOwner) return undefined;
  const open = eq(comments.restricted, false);
  if (!viewer) return open;
  return or(
    open,
    eq(comments.userId, viewer.id),
    exists(
      getDb()
        .select({ one: sql`1` })
        .from(commentGroups)
        .innerJoin(peopleGroupMembers, eq(peopleGroupMembers.groupId, commentGroups.groupId))
        .where(and(eq(commentGroups.commentId, comments.id), eq(peopleGroupMembers.email, viewer.email.trim().toLowerCase()))),
    ),
  );
}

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
export async function listComments(slug: string, viewer: Viewer | null): Promise<CommentView[] | null> {
  await connection();
  const post = await readablePost(slug, viewer);
  if (!post) return null;
  const rows = await getDb()
    .select({
      id: comments.id,
      body: comments.body,
      createdAt: comments.createdAt,
      userId: comments.userId,
      restricted: comments.restricted,
      name: user.name,
      email: user.email,
    })
    .from(comments)
    .innerJoin(user, eq(user.id, comments.userId))
    .where(and(eq(comments.postId, post.id), isNull(comments.deletedAt), commentVisibleTo(viewer)))
    .orderBy(asc(comments.createdAt))
    .limit(500);
  const shared = viewer?.isOwner && rows.length > 0 ? await getDb().select().from(commentGroups).where(inArray(commentGroups.commentId, rows.map((r) => r.id))) : [];
  return rows.map((r) => ({
    id: r.id,
    body: r.body,
    createdAt: r.createdAt,
    authorName: cleanName(r.name) || "Reader",
    byOwner: isOwnerEmail(r.email),
    mine: viewer?.id === r.userId,
    ...(viewer?.isOwner
      ? { authorEmail: r.email, restricted: r.restricted, groupIds: shared.filter((s) => s.commentId === r.id).map((s) => s.groupId) }
      : {}),
  }));
}

/** Per-user and per-IP limits for posting. The owner is exempt. */
export const COMMENT_LIMITS = [
  { scope: "user", limit: 5, windowSeconds: 60 },
  { scope: "user-day", limit: 50, windowSeconds: 86_400 },
  { scope: "ip", limit: 20, windowSeconds: 3_600 },
] as const;

/** Shown when a banned address tries to comment. */
export const BANNED = "Commenting isn't available for this address.";

/** Adds a comment. Throws CommentError with a message fit for the reader. */
export async function addComment(
  slug: string,
  viewer: Viewer | null,
  input: { body: string; name?: string },
  ip: string,
): Promise<void> {
  if (!viewer) throw new CommentError("Sign in to comment.");
  if (!viewer.isOwner && (await isBanned(viewer.email))) throw new CommentError(BANNED);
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
  appMetrics().comments.add(1, { viewer: viewer.isOwner ? "owner" : "reader" });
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
// Everything below checks the owner itself (assertOwner throws Unauthorized), so a caller that forgets cannot expose it.

/**
 * Bans the author of a comment: blocks their email, takes them off the People list, hides all their
 * comments, ends their sessions and disconnects their assistants (lib/connections.ts), all or nothing.
 * Returns the banned email, or null when there is no such comment or it is the owner's.
 */
export async function banCommentAuthor(commentId: string): Promise<string | null> {
  await assertOwner();
  const [author] = await getDb()
    .select({ id: user.id, email: user.email })
    .from(comments)
    .innerJoin(user, eq(user.id, comments.userId))
    .where(eq(comments.id, commentId))
    .limit(1);
  if (!author || isOwnerEmail(author.email)) return null;
  const email = author.email.toLowerCase();
  await getDb().transaction(async (tx) => {
    await tx.insert(bannedEmails).values({ email }).onConflictDoNothing();
    await tx.delete(people).where(eq(people.email, email));
    await tx.update(comments).set({ deletedAt: new Date() }).where(and(eq(comments.userId, author.id), isNull(comments.deletedAt)));
    await tx.delete(session).where(eq(session.userId, author.id));
    await disconnect(tx, author.id);
  });
  return email;
}

export async function unbanEmail(email: string) {
  await assertOwner();
  await getDb().delete(bannedEmails).where(eq(bannedEmails.email, email.trim().toLowerCase()));
}

export type AdminComment = {
  id: string;
  body: string;
  createdAt: Date;
  authorName: string;
  authorEmail: string;
  postTitle: string;
  postSlug: string;
  restricted: boolean;
  groupIds: string[];
};

/** The newest comments across all posts, for /admin/comments. */
export async function listRecentComments(limit = 100): Promise<AdminComment[]> {
  await assertOwner();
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
      restricted: comments.restricted,
    })
    .from(comments)
    .innerJoin(user, eq(user.id, comments.userId))
    .innerJoin(posts, eq(posts.id, comments.postId))
    .where(isNull(comments.deletedAt))
    .orderBy(desc(comments.createdAt))
    .limit(limit);
  const shared = rows.length > 0 ? await getDb().select().from(commentGroups).where(inArray(commentGroups.commentId, rows.map((r) => r.id))) : [];
  return rows.map((r) => ({
    ...r,
    authorName: cleanName(r.authorName) || "Reader",
    groupIds: shared.filter((s) => s.commentId === r.id).map((s) => s.groupId),
  }));
}

export async function listBannedEmails(): Promise<{ email: string; createdAt: Date }[]> {
  await assertOwner();
  await connection();
  return getDb().select().from(bannedEmails).orderBy(desc(bannedEmails.createdAt));
}
