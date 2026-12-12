import "server-only";
import { and, desc, eq, isNotNull, notInArray, sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb, type Db } from "@/db";
import { postRevisions, posts } from "@/db/schema";
import { isEmptyDoc, readingMinutes, type JSONContent } from "@/lib/editor/schema";
import type { EditRecord, EditStatus, ProposedEdit } from "@/lib/edits";

/**
 * Version history for the owner. A post's history is a list of numbered versions, each by one author:
 * "human" (the owner typing) or "agent" (the assistant's edits). The latest version is the open one:
 * a save by the same author updates it in place, a save by the other author starts the next version.
 * Callers MUST have verified the owner before using anything here.
 */

export const KEEP_REVISIONS = 100;

export type Author = "human" | "agent";
export type RevisionReason = "edit" | "proposal" | "restore" | "mcp" | "baseline" | /* legacy */ "autosave" | "publish" | "unpublish" | "schedule" | "before restore" | "before agent edit";
export type RevisionSummary = {
  id: string;
  number: number | null;
  author: Author;
  reason: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
  /** Agent versions: the edits proposed in it and what became of them. */
  edits: EditRecord[] | null;
};
export type Revision = RevisionSummary & { description: string; content: JSONContent };
export type RevisionText = { title: string; description: string; content: JSONContent };

/** A database handle or a transaction on it (a transaction nests as a savepoint). */
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Handle = Db | Tx;

const latestFirst = [sql`coalesce(${postRevisions.number}, 0) desc`, desc(postRevisions.createdAt)] as const;

/** Locks the post row (so numbering cannot race) and returns its text; null when the post is gone. */
async function lockPostText(t: Handle, postId: string): Promise<RevisionText | null> {
  const [post] = await t
    .select({ title: posts.title, description: posts.description, content: posts.content })
    .from(posts)
    .where(eq(posts.id, postId))
    .for("update")
    .limit(1);
  return post ?? null;
}

async function openVersion(t: Handle, postId: string) {
  const [open] = await t
    .select()
    .from(postRevisions)
    .where(eq(postRevisions.postId, postId))
    .orderBy(...latestFirst)
    .limit(1);
  return open;
}

async function insertVersion(t: Handle, postId: string, author: Author, reason: RevisionReason, text: RevisionText, edits: EditRecord[] | null) {
  const [{ next }] = await t
    .select({ next: sql<number>`coalesce(max(${postRevisions.number}), 0) + 1` })
    .from(postRevisions)
    .where(eq(postRevisions.postId, postId));
  const [row] = await t
    .insert(postRevisions)
    .values({ postId, author, reason, number: Number(next), edits, ...text })
    .returning({ id: postRevisions.id, number: postRevisions.number });
  const keep = t
    .select({ id: postRevisions.id })
    .from(postRevisions)
    .where(eq(postRevisions.postId, postId))
    .orderBy(...latestFirst)
    .limit(KEEP_REVISIONS);
  await t.delete(postRevisions).where(and(eq(postRevisions.postId, postId), notInArray(postRevisions.id, keep)));
  return { id: row.id, number: row.number! };
}

/** Versions a later save may update in place. Rows from before versions (autosave, publish, ...) are snapshots: never rewritten. */
const OPEN_REASONS = new Set<string>(["edit", "proposal", "restore", "mcp"] satisfies RevisionReason[]);

/** Both sides come back from jsonb, so key order is normalized and string equality is exact. */
function sameText(a: RevisionText, b: RevisionText) {
  return a.title === b.title && a.description === b.description && JSON.stringify(a.content) === JSON.stringify(b.content);
}

/**
 * Records the post's current text (read inside the caller's transaction, after the caller wrote it)
 * as `author`'s version: in place when the open version is the same author's, unpublished and `fresh`
 * is not set; a new numbered version otherwise. Does nothing when the text equals the open version's.
 * Keeps the newest KEEP_REVISIONS.
 */
export async function recordVersion(db: Handle, postId: string, author: Author, { reason = "edit", fresh = false }: { reason?: RevisionReason; fresh?: boolean } = {}): Promise<void> {
  await db.transaction(async (t) => {
    const text = await lockPostText(t, postId);
    if (!text) return;
    const open = await openVersion(t, postId);
    if (!fresh) {
      if (open && sameText(open, text)) return;
      if (!open && !text.title && isEmptyDoc(text.content)) return; // nothing worth keeping in a brand-new post
    }
    if (!fresh && open && open.author === author && !open.publishedAt && OPEN_REASONS.has(open.reason)) {
      await t.update(postRevisions).set({ ...text, updatedAt: new Date() }).where(eq(postRevisions.id, open.id));
      return;
    }
    await insertVersion(t, postId, author, reason, text, null);
  });
}

/**
 * Opening the editor: when no version can hold the text as it is now (the post has none, or only
 * snapshots from before versions with other text), records it as a frozen "baseline" version, so the
 * first save, which updates or starts a version with the edit in it, never loses where it started.
 */
export async function recordBaseline(postId: string): Promise<void> {
  await getDb().transaction(async (t) => {
    const text = await lockPostText(t, postId);
    if (!text) return;
    const open = await openVersion(t, postId);
    if (open && (OPEN_REASONS.has(open.reason) || sameText(open, text))) return;
    if (!open && !text.title && isEmptyDoc(text.content)) return;
    await insertVersion(t, postId, "human", "baseline", text, null);
  });
}

/** Marks the open version as published (after recording the current text), which freezes it. */
export async function markPublished(db: Handle, postId: string): Promise<void> {
  await db.transaction(async (t) => {
    await recordVersion(t, postId, "human");
    const open = await openVersion(t, postId);
    if (open) await t.update(postRevisions).set({ publishedAt: new Date() }).where(eq(postRevisions.id, open.id));
  });
}

function summary(r: typeof postRevisions.$inferSelect): RevisionSummary {
  return {
    id: r.id,
    number: r.number,
    author: r.author,
    reason: r.reason,
    title: r.title,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    publishedAt: r.publishedAt,
    edits: r.edits,
  };
}

export async function listRevisions(postId: string): Promise<RevisionSummary[]> {
  await connection();
  const rows = await getDb()
    .select()
    .from(postRevisions)
    .where(eq(postRevisions.postId, postId))
    .orderBy(...latestFirst);
  return rows.map(summary);
}

export async function getRevision(postId: string, revisionId: string): Promise<Revision | null> {
  await connection();
  const [r] = await getDb()
    .select()
    .from(postRevisions)
    .where(and(eq(postRevisions.id, revisionId), eq(postRevisions.postId, postId)))
    .limit(1);
  return r ? { ...summary(r), description: r.description, content: r.content } : null;
}

/** The version right before `revisionId` (by number, then time), for the diff. */
export async function previousRevision(postId: string, revisionId: string): Promise<RevisionText | null> {
  await connection();
  const rows = await getDb()
    .select({ id: postRevisions.id, title: postRevisions.title, description: postRevisions.description, content: postRevisions.content })
    .from(postRevisions)
    .where(eq(postRevisions.postId, postId))
    .orderBy(...latestFirst);
  const i = rows.findIndex((r) => r.id === revisionId);
  const prev = i >= 0 ? rows[i + 1] : undefined;
  return prev ? { title: prev.title, description: prev.description, content: prev.content } : null;
}

/** Puts validated version text back on the post and records it as a fresh human version ("restore"). */
export async function restoreRevision(postId: string, text: RevisionText): Promise<void> {
  await getDb().transaction(async (tx) => {
    await tx
      .update(posts)
      .set({ ...text, minutes: readingMinutes(text.content), updatedAt: new Date() })
      .where(eq(posts.id, postId));
    await recordVersion(tx, postId, "human", { reason: "restore", fresh: true });
  });
}

/**
 * The assistant proposes `edits`: the owner's text is kept as it is (a human version), then they are
 * added to the open agent version, or to a new one (content = the current text) when the open version
 * is not an unpublished agent version. Edits already recorded (same id) are not added twice.
 */
export async function startAgentReview(postId: string, edits: ProposedEdit[]): Promise<{ revisionId: string; number: number }> {
  return getDb().transaction(async (tx) => {
    const text = await lockPostText(tx, postId);
    if (!text) throw new Error("Post not found.");
    await recordVersion(tx, postId, "human");
    const open = await openVersion(tx, postId);
    const pending: EditRecord[] = edits.map((e) => ({ ...e, status: "pending" }));
    if (open && open.author === "agent" && !open.publishedAt) {
      const have = new Set((open.edits ?? []).map((e) => e.id));
      const merged = [...(open.edits ?? []), ...pending.filter((e) => !have.has(e.id))];
      await tx.update(postRevisions).set({ edits: merged, updatedAt: new Date() }).where(eq(postRevisions.id, open.id));
      return { revisionId: open.id, number: open.number ?? 0 };
    }
    const row = await insertVersion(tx, postId, "agent", "proposal", text, pending);
    return { revisionId: row.id, number: row.number };
  });
}

/** Sets what became of each edit, in whichever version holds it. Only `pending` edits change. */
export async function decideEdits(postId: string, decisions: { id: string; status: Exclude<EditStatus, "pending"> }[]): Promise<void> {
  if (!decisions.length) return;
  const byId = new Map(decisions.map((d) => [d.id, d.status]));
  await getDb().transaction(async (tx) => {
    const rows = await tx
      .select({ id: postRevisions.id, edits: postRevisions.edits })
      .from(postRevisions)
      .where(and(eq(postRevisions.postId, postId), isNotNull(postRevisions.edits)))
      .for("update");
    for (const r of rows) {
      let changed = false;
      const edits = (r.edits ?? []).map((e) => {
        const status = byId.get(e.id);
        if (e.status !== "pending" || !status) return e;
        changed = true;
        return { ...e, status };
      });
      if (changed) await tx.update(postRevisions).set({ edits }).where(eq(postRevisions.id, r.id));
    }
  });
}

/** Every pending edit of the post, oldest version first. */
export async function pendingEdits(postId: string): Promise<ProposedEdit[]> {
  await connection();
  const rows = await getDb()
    .select({ edits: postRevisions.edits })
    .from(postRevisions)
    .where(and(eq(postRevisions.postId, postId), isNotNull(postRevisions.edits)))
    .orderBy(sql`coalesce(${postRevisions.number}, 0) asc`, postRevisions.createdAt);
  return rows.flatMap((r) => (r.edits ?? []).filter((e) => e.status === "pending").map((e) => ({ id: e.id, find: e.find, replace: e.replace, ...(e.why === undefined ? {} : { why: e.why }) })));
}
