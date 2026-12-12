import "server-only";
import type { UIMessage } from "ai";
import { eq } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db";
import { brainstorms } from "@/db/schema";
import type { Outline } from "@/lib/outline";

/**
 * Conversations with the writing assistant (see `brainstorms` in db/schema.ts). Owner-only: callers MUST
 * have verified the owner before using anything here.
 */

/** Messages kept per conversation; older ones are dropped on save. */
const KEEP_MESSAGES = 200;

export type Brainstorm = { id: string; postId: string; messages: UIMessage[]; outline: Outline };

const columns = { id: brainstorms.id, postId: brainstorms.postId, messages: brainstorms.messages, outline: brainstorms.outline };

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

export async function saveMessages(id: string, messages: UIMessage[]) {
  await getDb()
    .update(brainstorms)
    .set({ messages: messages.slice(-KEEP_MESSAGES), updatedAt: new Date() })
    .where(eq(brainstorms.id, id));
}

export async function saveOutline(id: string, outline: Outline) {
  await getDb().update(brainstorms).set({ outline, updatedAt: new Date() }).where(eq(brainstorms.id, id));
}

/** Forgets the conversation, keeping the outline. */
export async function clearConversation(id: string) {
  await getDb().update(brainstorms).set({ messages: [], updatedAt: new Date() }).where(eq(brainstorms.id, id));
}
