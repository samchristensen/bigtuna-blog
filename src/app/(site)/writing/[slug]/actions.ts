"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { COMMENT_MAX_CHARS, COMMENT_NAME_MAX_CHARS } from "@/content/site";
import { addComment, CommentError, deleteComment } from "@/lib/comments";
import { clientIp } from "@/lib/rate-limit";
import { getViewer } from "@/lib/session";

export type CommentResult = { ok: true } | { ok: false; error: string };

const commentSchema = z.object({
  body: z.string().max(COMMENT_MAX_CHARS * 2),
  name: z.string().max(COMMENT_NAME_MAX_CHARS * 2).optional(),
  /** Honeypot. Hidden from people; anything in it means a bot. */
  website: z.string().max(200).optional(),
});

export async function addCommentAction(slug: string, input: unknown): Promise<CommentResult> {
  const parsed = commentSchema.safeParse(input);
  if (!parsed.success || !z.string().min(1).max(80).safeParse(slug).success) return { ok: false, error: "Invalid comment." };
  // Bots get a success and nothing is stored.
  if (parsed.data.website) return { ok: true };
  try {
    await addComment(slug, await getViewer(), parsed.data, clientIp(await headers()));
    return { ok: true };
  } catch (e) {
    if (e instanceof CommentError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: "Couldn't post that. Try again." };
  }
}

export async function deleteCommentAction(id: string): Promise<CommentResult> {
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid comment." };
  try {
    const viewer = await getViewer();
    if (!viewer) return { ok: false, error: "You are signed out." };
    return (await deleteComment(id, viewer)) ? { ok: true } : { ok: false, error: "You can't delete that comment." };
  } catch (e) {
    console.error(e);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}
