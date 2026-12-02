"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import type { JSONContent } from "@/lib/editor/schema";
import { inviteEmail, sendEmail } from "@/lib/email";
import { createDraft, deletePost, getPostById, PostError, publishPost, savePost, unpublishPost } from "@/lib/posts";
import { assertOwner } from "@/lib/session";

const MAX_CONTENT_BYTES = 2_000_000;

const contentSchema = z
  .custom<JSONContent>((v) => typeof v === "object" && v !== null && (v as JSONContent).type === "doc", "Invalid document")
  .refine((v) => JSON.stringify(v).length <= MAX_CONTENT_BYTES, "Post is too large");

const saveSchema = z.object({
  title: z.string().max(200),
  description: z.string().max(400),
  slug: z.string().min(1).max(80),
  visibility: z.enum(["public", "private"]),
  tags: z.array(z.string().max(40)).max(12),
  invites: z.array(z.email().max(254)).max(50),
  content: contentSchema,
});

export type ActionResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function guarded<T>(fn: () => Promise<T>): Promise<ActionResult<T extends object ? T : object>> {
  try {
    await assertOwner();
    return { ok: true, ...((await fn()) as object) } as ActionResult<T extends object ? T : object>;
  } catch (e) {
    if (e instanceof PostError) return { ok: false, error: e.message };
    if (e instanceof Error && e.message === "Unauthorized") return { ok: false, error: "You are signed out. Sign in again." };
    console.error(e);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

export async function createPostAction() {
  await assertOwner();
  const id = await createDraft();
  redirect(`/admin/posts/${id}`);
}

export async function savePostAction(id: string, input: unknown) {
  const parsed = saveSchema.safeParse(input);
  if (!z.uuid().safeParse(id).success || !parsed.success) return { ok: false, error: "Invalid post data." } as const;
  return guarded(async () => {
    const r = await savePost(id, parsed.data);
    return { slug: r.slug, updatedAt: r.updatedAt.toISOString() };
  });
}

export async function publishPostAction(id: string) {
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid post." } as const;
  return guarded(async () => {
    const r = await publishPost(id);
    return { slug: r.slug, publishedAt: r.publishedAt.toISOString() };
  });
}

export async function unpublishPostAction(id: string) {
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid post." } as const;
  return guarded(async () => {
    await unpublishPost(id);
    return {};
  });
}

export async function sendInviteAction(id: string, email: string) {
  const to = z.email().safeParse(email.trim().toLowerCase());
  if (!z.uuid().safeParse(id).success || !to.success) return { ok: false, error: "Invalid email address." } as const;
  return guarded(async () => {
    const post = await getPostById(id);
    if (!post) throw new PostError("Post not found.");
    if (post.status !== "published") throw new PostError("Publish the post before sending invitations.");
    if (post.visibility !== "private") throw new PostError("This post is public; anyone can read it.");
    if (!post.invites.includes(to.data)) throw new PostError("Add that address to the reader list and let it save first.");
    const origin = process.env.BETTER_AUTH_URL ?? "https://bigtuna.dev";
    await sendEmail(inviteEmail(to.data, { title: post.title, url: `${origin}/writing/${post.slug}` }));
    return {};
  });
}

export async function deletePostAction(id: string) {
  await assertOwner();
  if (!z.uuid().safeParse(id).success) return;
  await deletePost(id);
  redirect("/admin");
}
