import "server-only";
import type { UIMessage } from "ai";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db";
import { brainstorms } from "@/db/schema";
import { EMPTY_DOC } from "@/lib/editor/schema";
import type { Outline } from "@/lib/outline";
import { outlineToBlocks } from "@/lib/outline";
import { createAgentDraft } from "@/lib/posts";

/**
 * Conversations with the writing assistant (see `brainstorms` in db/schema.ts). Owner-only: callers MUST
 * have verified the owner before using anything here.
 */

/** Messages kept per conversation; older ones are dropped on save. */
const KEEP_MESSAGES = 200;

export type Brainstorm = { id: string; postId: string | null; title: string; messages: UIMessage[]; outline: Outline };
export type IdeaSummary = { id: string; title: string; sections: number; messages: number; updatedAt: Date };

const columns = { id: brainstorms.id, postId: brainstorms.postId, title: brainstorms.title, messages: brainstorms.messages, outline: brainstorms.outline };

export async function getBrainstorm(id: string): Promise<Brainstorm | null> {
  await connection();
  const [row] = await getDb().select(columns).from(brainstorms).where(eq(brainstorms.id, id)).limit(1);
  return row ?? null;
}

/** The post's conversation, created on first use. */
export async function postBrainstorm(postId: string): Promise<Brainstorm> {
  const db = getDb();
  await db.insert(brainstorms).values({ postId }).onConflictDoNothing({ target: brainstorms.postId });
  const [row] = await db.select(columns).from(brainstorms).where(eq(brainstorms.postId, postId)).limit(1);
  return row;
}

/** Ideas not yet turned into a draft, newest first. */
export async function listIdeas(): Promise<IdeaSummary[]> {
  await connection();
  return getDb()
    .select({
      id: brainstorms.id,
      title: brainstorms.title,
      sections: sql<number>`jsonb_array_length(${brainstorms.outline})`.mapWith(Number),
      messages: sql<number>`jsonb_array_length(${brainstorms.messages})`.mapWith(Number),
      updatedAt: brainstorms.updatedAt,
    })
    .from(brainstorms)
    .where(isNull(brainstorms.postId))
    .orderBy(desc(brainstorms.updatedAt));
}

export async function createIdea(): Promise<string> {
  const [row] = await getDb().insert(brainstorms).values({}).returning({ id: brainstorms.id });
  return row.id;
}

export async function saveMessages(id: string, messages: UIMessage[]) {
  await getDb()
    .update(brainstorms)
    .set({ messages: messages.slice(-KEEP_MESSAGES), updatedAt: new Date() })
    .where(eq(brainstorms.id, id));
}

export async function saveOutline(id: string, outline: Outline) {
  await getDb().update(brainstorms).set({ outline, updatedAt: new Date() }).where(eq(brainstorms.id, id));
}

/** Names an idea. Ideas only: a post's conversation goes by the post's title. */
export async function renameIdea(id: string, title: string) {
  await getDb()
    .update(brainstorms)
    .set({ title, updatedAt: new Date() })
    .where(and(eq(brainstorms.id, id), isNull(brainstorms.postId)));
}

/** Forgets the conversation, keeping the outline. */
export async function clearConversation(id: string) {
  await getDb().update(brainstorms).set({ messages: [], updatedAt: new Date() }).where(eq(brainstorms.id, id));
}

export async function deleteIdea(id: string) {
  await getDb()
    .delete(brainstorms)
    .where(and(eq(brainstorms.id, id), isNull(brainstorms.postId)));
}

/**
 * Starts a draft from an idea: the idea's name as the title, its outline as headings and outline notes.
 * The conversation moves to the new post, so it carries on in the editor's panel. Null when the idea is
 * gone or already has a draft.
 */
export async function startDraftFromIdea(id: string): Promise<string | null> {
  const idea = await getBrainstorm(id);
  if (!idea || idea.postId) return null;
  const blocks = outlineToBlocks(idea.outline);
  const { id: postId } = await createAgentDraft({
    title: idea.title,
    description: "",
    content: blocks.length ? { type: "doc", content: blocks } : EMPTY_DOC,
    tags: [],
  });
  await getDb().update(brainstorms).set({ postId, updatedAt: new Date() }).where(eq(brainstorms.id, id));
  return postId;
}
