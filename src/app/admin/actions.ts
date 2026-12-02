"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { MEDIA_URL_RE, type JSONContent } from "@/lib/editor/schema";
import { inviteEmail, sendEmail } from "@/lib/email";
import { createDraft, createSeries, deletePost, getPostById, PostError, publishPost, savePost, unpublishPost } from "@/lib/posts";
import { assertOwner } from "@/lib/session";

const MAX_CONTENT_BYTES = 2_000_000;

const contentSchema = z
  .custom<JSONContent>((v) => typeof v === "object" && v !== null && (v as JSONContent).type === "doc", "Invalid document")
  .refine((v) => JSON.stringify(v).length <= MAX_CONTENT_BYTES, "Post is too large");

/** An https URL, or empty (stored as null). */
const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || (z.url().safeParse(v).success && v.startsWith("https://")), "Use a full https:// link")
  .transform((v) => v || null);

const saveSchema = z.object({
  title: z.string().max(200),
  description: z.string().max(400),
  slug: z.string().min(1).max(80),
  visibility: z.enum(["public", "private"]),
  tags: z.array(z.string().max(40)).max(12),
  invites: z.array(z.email().max(254)).max(50),
  content: contentSchema,
  isProject: z.boolean(),
  repoUrl: httpsUrl,
  liveUrl: httpsUrl,
  stack: z.array(z.string().max(40)).max(12),
  coverImage: z.string().regex(MEDIA_URL_RE).nullable(),
  seriesId: z.uuid().nullable(),
  seriesPosition: z.number().int().min(1).max(999).nullable(),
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
  if (!z.uuid().safeParse(id).success || !parsed.success) {
    const bad = parsed.error?.issues[0]?.message;
    return { ok: false, error: bad?.startsWith("Use a full") ? bad : "Invalid post data." } as const;
  }
  return guarded(async () => {
    const r = await savePost(id, parsed.data);
    return { slug: r.slug, updatedAt: r.updatedAt.toISOString() };
  });
}

export async function createSeriesAction(title: string) {
  const parsed = z.string().trim().min(1).max(120).safeParse(title);
  if (!parsed.success) return { ok: false, error: "Give the series a name (up to 120 characters)." } as const;
  return guarded(async () => ({ series: await createSeries(parsed.data) }));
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
