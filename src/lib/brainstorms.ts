import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db";
import { brainstorms, posts, writerConversations } from "@/db/schema";
import { EMPTY_DOC } from "@/lib/editor/schema";
import type { Outline } from "@/lib/outline";
import { outlineFromDoc, outlineToBlocks } from "@/lib/outline";
import { createAgentDraft } from "@/lib/posts";

/**
 * The writing assistant's brainstorms (see `brainstorms` in db/schema.ts): an idea or a post, with the
 * outline the agents keep. The conversations themselves live in Kerby (`writer_conversations` maps each
 * agent's to its brainstorm). Owner-only: callers MUST have verified the owner (or an owner's MCP token
 * with posts:write) before using anything here.
 */

export type Brainstorm = { id: string; postId: string | null; title: string; outline: Outline };
/** `agents`: how many agents have a conversation about it. */
export type IdeaSummary = { id: string; title: string; sections: number; agents: number; updatedAt: Date };

const columns = { id: brainstorms.id, postId: brainstorms.postId, title: brainstorms.title, outline: brainstorms.outline };

export async function getBrainstorm(id: string): Promise<Brainstorm | null> {
  await connection();
  const [row] = await getDb().select(columns).from(brainstorms).where(eq(brainstorms.id, id)).limit(1);
  return row ?? null;
}

/** The post's brainstorm, created on first use. */
export async function postBrainstorm(postId: string): Promise<Brainstorm> {
  const db = getDb();
  await db.insert(brainstorms).values({ postId }).onConflictDoNothing({ target: brainstorms.postId });
  const [row] = await db.select(columns).from(brainstorms).where(eq(brainstorms.postId, postId)).limit(1);
  return row;
}

/**
 * What an agent works on, by brainstorm id: a free-standing idea, a draft (whose outline lives in the
 * document, read here from the saved draft with its section ids), or a live or scheduled post (whose
 * outline stays with the brainstorm). Null when there is no such brainstorm.
 */
export type BrainstormContext =
  | { kind: "idea"; title: string; outline: Outline }
  | { kind: "draft" | "post"; postId: string; title: string; outline: Outline };

export async function brainstormContext(id: string): Promise<BrainstormContext | null> {
  const [row] = await getDb()
    .select({ ...columns, postTitle: posts.title, status: posts.status, content: posts.content })
    .from(brainstorms)
    .leftJoin(posts, eq(posts.id, brainstorms.postId))
    .where(eq(brainstorms.id, id))
    .limit(1);
  if (!row) return null;
  if (!row.postId || !row.content) return { kind: "idea", title: row.title, outline: row.outline };
  return row.status === "draft"
    ? { kind: "draft", postId: row.postId, title: row.postTitle ?? "", outline: outlineFromDoc(row.content) }
    : { kind: "post", postId: row.postId, title: row.postTitle ?? "", outline: row.outline };
}

/** Ideas not yet turned into a draft, newest first. */
export async function listIdeas(): Promise<IdeaSummary[]> {
  await connection();
  return getDb()
    .select({
      id: brainstorms.id,
      title: brainstorms.title,
      sections: sql<number>`jsonb_array_length(${brainstorms.outline})`.mapWith(Number),
      agents: sql<number>`(select count(*) from ${writerConversations} where ${writerConversations.brainstormId} = ${brainstorms.id})`.mapWith(Number),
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

/**
 * Saves the outline. `pending`: an agent's outline for a draft, which only the editor writes into the
 * document; it stays pending until an editor has applied or dismissed it. The owner's own edits are never pending.
 */
export async function saveOutline(id: string, outline: Outline, { pending = false }: { pending?: boolean } = {}) {
  await getDb().update(brainstorms).set({ outline, outlinePending: pending, updatedAt: new Date() }).where(eq(brainstorms.id, id));
}

/** The agent's outline for this draft that no editor has applied yet, or null. */
export async function pendingDraftOutline(postId: string): Promise<{ brainstormId: string; outline: Outline } | null> {
  const [row] = await getDb()
    .select({ brainstormId: brainstorms.id, outline: brainstorms.outline })
    .from(brainstorms)
    .innerJoin(posts, eq(posts.id, brainstorms.postId))
    .where(and(eq(brainstorms.postId, postId), eq(brainstorms.outlinePending, true), eq(posts.status, "draft")))
    .limit(1);
  return row && row.outline.length ? row : null;
}

/** The editor applied the pending outline, or the owner dismissed it. */
export async function settleOutline(id: string) {
  await getDb().update(brainstorms).set({ outlinePending: false }).where(eq(brainstorms.id, id));
}

/** Names an idea. False when `id` is not an idea (a post's brainstorm goes by the post's title). */
export async function renameIdea(id: string, title: string): Promise<boolean> {
  const rows = await getDb()
    .update(brainstorms)
    .set({ title, updatedAt: new Date() })
    .where(and(eq(brainstorms.id, id), isNull(brainstorms.postId)))
    .returning({ id: brainstorms.id });
  return rows.length > 0;
}

/** The Kerby conversation of `agent` on this brainstorm, if one was started. */
export async function agentConversationId(brainstormId: string, agent: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ id: writerConversations.conversationId })
    .from(writerConversations)
    .where(and(eq(writerConversations.brainstormId, brainstormId), eq(writerConversations.agent, agent)))
    .limit(1);
  return row?.id ?? null;
}

/**
 * Records a new conversation for (brainstorm, agent) and returns the one that holds: when two requests
 * race, the first insert wins and the loser's conversation is simply never used.
 */
export async function keepAgentConversation(brainstormId: string, agent: string, conversationId: string): Promise<string> {
  const db = getDb();
  await db.insert(writerConversations).values({ brainstormId, agent, conversationId }).onConflictDoNothing();
  await db.update(brainstorms).set({ updatedAt: new Date() }).where(eq(brainstorms.id, brainstormId));
  return (await agentConversationId(brainstormId, agent)) ?? conversationId;
}

/** Forgets the agent's conversation here (Kerby keeps the transcript); its next message starts a new one. */
export async function forgetAgentConversation(brainstormId: string, agent: string) {
  await getDb()
    .delete(writerConversations)
    .where(and(eq(writerConversations.brainstormId, brainstormId), eq(writerConversations.agent, agent)));
}

export async function deleteIdea(id: string) {
  await getDb()
    .delete(brainstorms)
    .where(and(eq(brainstorms.id, id), isNull(brainstorms.postId)));
}

/**
 * Starts a draft from an idea: the idea's name as the title, its outline as headings and outline notes.
 * The conversations move to the new post, so they carry on in the editor's panel. Null when the idea is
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
