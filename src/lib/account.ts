import "server-only";
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db";
import type { ActionResult } from "@/lib/action-result";
import { account, comments, posts, rateLimits, user } from "@/db/schema";
import { cleanName, COMMENT_LIMITS } from "@/lib/comments";
import { isOwnerEmail } from "@/lib/owner";
import { readable } from "@/lib/posts";
import type { Viewer } from "@/lib/session";

/**
 * A reader's own account (/account): their display name, how they sign in, their comments, and
 * deleting it all. Deleting removes the user row; the schema cascades that to sessions, Google/GitHub
 * links (with their tokens), connected assistants and comments, and turns their post views into
 * anonymous counts (post_views.user_id is set null). Bans, the People list and post invites are the
 * owner's lists, keyed by email, and stay: a banned person cannot shed a ban by deleting their account.
 */

/** How long after signing in an account may be deleted without signing in again. */
export const FRESH_SIGN_IN_MS = 15 * 60_000;

export const isFreshSignIn = (signedInAt: Date | null, now = new Date()) =>
  signedInAt !== null && now.getTime() - signedInAt.getTime() < FRESH_SIGN_IN_MS;

/** Ways to sign in, as Better Auth names them in `account.provider_id`. An emailed link has no row. */
export type SignInMethod = "google" | "github" | "credential";

export type MyComment = { id: string; body: string; createdAt: Date; postTitle: string; postSlug: string };

export type AccountOverview = {
  name: string;
  methods: SignInMethod[];
  /** Newest first, on posts the viewer can still read. */
  comments: MyComment[];
  /** Comments on posts they can no longer open (unpublished, or an invite withdrawn): counted, never named. */
  unlistedComments: number;
};

const METHODS: readonly string[] = ["google", "github", "credential"] satisfies SignInMethod[];
const COMMENT_LIST_LIMIT = 200;

export async function getAccountOverview(viewer: Viewer): Promise<AccountOverview> {
  await connection();
  const db = getDb();
  const [[row], links, listed, [{ total }]] = await Promise.all([
    db.select({ name: user.name }).from(user).where(eq(user.id, viewer.id)),
    db.selectDistinct({ providerId: account.providerId }).from(account).where(eq(account.userId, viewer.id)),
    db
      .select({ id: comments.id, body: comments.body, createdAt: comments.createdAt, postTitle: posts.title, postSlug: posts.slug })
      .from(comments)
      .innerJoin(posts, eq(posts.id, comments.postId))
      // The read rule, so a post they lost access to is not even named here.
      .where(and(eq(comments.userId, viewer.id), isNull(comments.deletedAt), readable(viewer)))
      .orderBy(desc(comments.createdAt))
      .limit(COMMENT_LIST_LIMIT),
    db
      .select({ total: count() })
      .from(comments)
      .where(and(eq(comments.userId, viewer.id), isNull(comments.deletedAt))),
  ]);
  return {
    name: cleanName(row?.name ?? ""),
    methods: METHODS.filter((m): m is SignInMethod => links.some((l) => l.providerId === m)),
    comments: listed,
    unlistedComments: Math.max(0, total - listed.length),
  };
}

/** Sets the name shown next to the viewer's comments, cleaned like a name given when commenting. */
export async function renameAccount(viewer: Viewer, raw: string): Promise<ActionResult<{ name: string }>> {
  const name = cleanName(raw);
  if (!name) return { ok: false, error: "Add a name to show with your comments." };
  await getDb().update(user).set({ name, updatedAt: new Date() }).where(eq(user.id, viewer.id));
  return { ok: true, name };
}

/**
 * Deletes the viewer's account and everything hanging off it (see the top of this file), all or
 * nothing. Refuses the owner. Callers MUST check the confirmation and a fresh sign-in first.
 * Returns whether an account was deleted.
 */
export async function deleteAccount(viewer: Viewer): Promise<boolean> {
  const db = getDb();
  const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, viewer.id));
  // Checked against the stored address, not just the viewer object handed in.
  if (!row || viewer.isOwner || isOwnerEmail(row.email)) return false;
  return db.transaction(async (tx) => {
    // Their per-reader comment counters (keyed by user id); per-IP ones are not theirs alone and expire.
    const keys = COMMENT_LIMITS.filter((l) => l.scope !== "ip").map((l) => `comment:${l.scope}:${viewer.id}`);
    await tx.delete(rateLimits).where(inArray(rateLimits.key, keys));
    const deleted = await tx.delete(user).where(eq(user.id, viewer.id)).returning({ id: user.id });
    return deleted.length > 0;
  });
}
