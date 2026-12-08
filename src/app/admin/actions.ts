"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { isLive } from "@/lib/access";
import type { ActionResult } from "@/lib/action-result";
import { createIdea, deleteIdea, forgetAgentConversation, getBrainstorm, postBrainstorm, renameIdea, saveOutline, settleOutline, startDraftFromIdea } from "@/lib/brainstorms";
import { banCommentAuthor, unbanEmail } from "@/lib/comments";
import { hasBeats, MEDIA_URL_RE, type JSONContent } from "@/lib/editor/schema";
import { inviteEmail, sendEmail } from "@/lib/email";
import { outlineSchema } from "@/lib/outline";
import { addPerson, PersonError, removePerson } from "@/lib/people";
import { createDraft, createSeries, deletePost, getPostById, markReviewed, PostError, publishPost, savePost, schedulePost, unpublishPost } from "@/lib/posts";
import { getRevision, listRevisions, restoreRevision } from "@/lib/revisions";
import { assertOwner, Unauthorized } from "@/lib/session";
import { saveSiteContent } from "@/lib/site-content";
import { siteOrigin } from "@/lib/site-url";
import { AGENT_ID, agentMessages, kerbyProblem, listAgents, WriterError } from "@/lib/writer";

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

/** The text of a post. Saves and revision restores both go through it. */
const textSchema = z.object({
  title: z.string().max(200),
  description: z.string().max(400),
  content: contentSchema,
});

/** The site copy edited at /admin/site. */
const siteContentSchema = z.object({
  homeIntro: contentSchema,
  homeMore: contentSchema,
  about: contentSchema,
});

const saveSchema = textSchema.extend({
  slug: z.string().min(1).max(80),
  visibility: z.enum(["public", "private"]),
  tags: z.array(z.string().max(40)).max(12),
  invites: z.array(z.email().max(254)).max(50),
  isProject: z.boolean(),
  repoUrl: httpsUrl,
  liveUrl: httpsUrl,
  stack: z.array(z.string().max(40)).max(12),
  coverImage: z.string().regex(MEDIA_URL_RE).nullable(),
  seriesId: z.uuid().nullable(),
  seriesPosition: z.number().int().min(1).max(999).nullable(),
});

/** Runs `fn` for the owner only, turning expected failures into messages and anything else into a generic one. */
async function guarded<T>(fn: () => Promise<T>): Promise<ActionResult<T extends object ? T : object>> {
  try {
    await assertOwner();
    return { ok: true, ...((await fn()) as object) } as ActionResult<T extends object ? T : object>;
  } catch (e) {
    if (e instanceof PostError || e instanceof PersonError || e instanceof WriterError) return { ok: false, error: e.message };
    if (e instanceof Unauthorized) return { ok: false, error: "You are signed out. Sign in again." };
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
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid post." } as const;
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const badLink = issue?.path[0] === "repoUrl" || issue?.path[0] === "liveUrl";
    return { ok: false, error: badLink ? issue.message : "Invalid post data." } as const;
  }
  return guarded(() => savePost(id, parsed.data));
}

/** The editor reports the version it shows; see markReviewed (an agent may publish only what the owner has seen). */
export async function markReviewedAction(id: string, version: number) {
  if (!z.uuid().safeParse(id).success || !Number.isInteger(version)) return { ok: false, error: "Invalid post." } as const;
  return guarded(async () => ({ current: await markReviewed(id, version) }));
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

export async function schedulePostAction(id: string, at: string) {
  const when = z.iso.datetime({ offset: true }).safeParse(at);
  if (!z.uuid().safeParse(id).success || !when.success) return { ok: false, error: "Pick a valid date and time." } as const;
  return guarded(async () => {
    const r = await schedulePost(id, new Date(when.data));
    return { slug: r.slug, publishAt: r.publishAt.toISOString() };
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
    if (!isLive(post)) throw new PostError("Publish the post before sending invitations.");
    if (post.visibility !== "private") throw new PostError("This post is public; anyone can read it.");
    if (!post.invites.includes(to.data)) throw new PostError("Add that address to the reader list and let it save first.");
    await sendEmail(inviteEmail(to.data, { title: post.title, url: `${siteOrigin()}/writing/${post.slug}` }));
    return {};
  });
}

export async function deletePostAction(id: string) {
  await assertOwner();
  if (!z.uuid().safeParse(id).success) return;
  await deletePost(id);
  redirect("/admin/posts");
}

/* -------------------------------- revisions ------------------------------- */

export async function listRevisionsAction(postId: string) {
  if (!z.uuid().safeParse(postId).success) return { ok: false, error: "Invalid post." } as const;
  return guarded(async () => ({
    revisions: (await listRevisions(postId)).map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
  }));
}

export async function getRevisionAction(postId: string, revisionId: string) {
  if (!z.uuid().safeParse(postId).success || !z.uuid().safeParse(revisionId).success) return { ok: false, error: "Invalid revision." } as const;
  return guarded(async () => {
    const r = await getRevision(postId, revisionId);
    if (!r) throw new PostError("That revision no longer exists.");
    return { revision: { ...r, createdAt: r.createdAt.toISOString() } };
  });
}

/** Restores a revision's text. It is validated exactly like a save before it touches the post. */
export async function restoreRevisionAction(postId: string, revisionId: string) {
  if (!z.uuid().safeParse(postId).success || !z.uuid().safeParse(revisionId).success) return { ok: false, error: "Invalid revision." } as const;
  return guarded(async () => {
    const r = await getRevision(postId, revisionId);
    if (!r) throw new PostError("That revision no longer exists.");
    const text = textSchema.safeParse(r);
    if (!text.success) throw new PostError("That revision is not a valid post and can't be restored.");
    if (hasBeats(text.data.content) && (await getPostById(postId))?.status !== "draft") {
      throw new PostError("That revision has outline notes, which only drafts may hold. Unpublish first to restore it.");
    }
    await restoreRevision(postId, text.data);
    return {};
  });
}

/* --------------------------------- comments -------------------------------- */

export async function banCommentAuthorAction(commentId: string) {
  if (!z.uuid().safeParse(commentId).success) return { ok: false, error: "Invalid comment." } as const;
  return guarded(async () => {
    if (!(await banCommentAuthor(commentId))) throw new PostError("Can't ban that author.");
    return {};
  });
}

export async function unbanEmailAction(email: string) {
  const parsed = z.email().max(254).safeParse(email.trim().toLowerCase());
  if (!parsed.success) return { ok: false, error: "Invalid email address." } as const;
  return guarded(async () => {
    await unbanEmail(parsed.data);
    return {};
  });
}

/* ---------------------------------- people --------------------------------- */

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));
const personSchema = z.object({ email: emailSchema, name: z.string().trim().max(80) });

export async function addPersonAction(input: unknown) {
  const parsed = personSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Enter a valid email address (and a name under 80 characters)." } as const;
  return guarded(async () => {
    await addPerson(parsed.data.email, parsed.data.name.replace(/\s+/g, " "));
    return {};
  });
}

export async function removePersonAction(email: string) {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return { ok: false, error: "Invalid email address." } as const;
  return guarded(async () => {
    await removePerson(parsed.data);
    return {};
  });
}

/* -------------------------------- site copy -------------------------------- */

export async function saveSiteContentAction(input: unknown) {
  const parsed = siteContentSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "That content is invalid or too large." } as const;
  }
  return guarded(async () => {
    await saveSiteContent(parsed.data);
    return {};
  });
}

/* ---------------------------- writing assistant ---------------------------- */

/** The post's conversation with the assistant (created on first open), for the editor's panel. */
export async function openPostBrainstormAction(postId: string) {
  if (!z.uuid().safeParse(postId).success) return { ok: false, error: "Invalid post." } as const;
  return guarded(async () => {
    if (!(await getPostById(postId))) throw new PostError("Post not found.");
    const { id, outline } = await postBrainstorm(postId);
    return { brainstorm: { id, outline } };
  });
}

/** Kerby's errors become the action's error; anything else is a bug (guarded logs it). */
async function viaKerby<T>(fn: () => Promise<T>) {
  return guarded(async () => {
    try {
      return await fn();
    } catch (e) {
      const problem = kerbyProblem(e);
      throw problem ? new WriterError(problem) : e;
    }
  });
}

/** The agents to pick from in the panel (Kerby's published `writer/*` prompts). */
export async function listAgentsAction() {
  return viaKerby(async () => ({ agents: await listAgents() }));
}

/** An agent's conversation on a brainstorm so far, for the panel. */
export async function agentMessagesAction(id: string, agent: string) {
  if (!z.uuid().safeParse(id).success || !AGENT_ID.test(agent)) return { ok: false, error: "Invalid conversation." } as const;
  return viaKerby(async () => ({ messages: await agentMessages(id, agent) }));
}

export async function createIdeaAction() {
  await assertOwner();
  const id = await createIdea();
  redirect(`/admin/ideas/${id}`);
}

export async function renameIdeaAction(id: string, title: string) {
  const parsed = z.string().trim().max(120).safeParse(title);
  if (!z.uuid().safeParse(id).success || !parsed.success) return { ok: false, error: "Use a name under 120 characters." } as const;
  return guarded(async () => {
    await renameIdea(id, parsed.data);
    return {};
  });
}

/** The owner's own edits to the outline (the assistant changes it through its tool). */
export async function saveOutlineAction(id: string, outline: unknown) {
  const parsed = outlineSchema.safeParse(outline);
  if (!z.uuid().safeParse(id).success || !parsed.success) return { ok: false, error: "That outline is invalid or too long." } as const;
  return guarded(async () => {
    await saveOutline(id, parsed.data);
    return {};
  });
}

/** The editor wrote an agent's outline into the draft, or the owner dismissed the offer: it is no longer pending. */
export async function settleOutlineAction(id: string) {
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid brainstorm." } as const;
  return guarded(async () => {
    await settleOutline(id);
    return {};
  });
}

/** Starts the agent over on this brainstorm: its next message opens a new Kerby conversation (Kerby keeps the old transcript). */
export async function clearConversationAction(id: string, agent: string) {
  if (!z.uuid().safeParse(id).success || !AGENT_ID.test(agent)) return { ok: false, error: "Invalid conversation." } as const;
  return guarded(async () => {
    await forgetAgentConversation(id, agent);
    return {};
  });
}

export async function deleteIdeaAction(id: string) {
  await assertOwner();
  if (!z.uuid().safeParse(id).success) return;
  await deleteIdea(id);
  redirect("/admin/ideas");
}

/** Turns an idea into a draft (its outline as headings and outline notes) and opens it in the editor. */
export async function startDraftAction(id: string) {
  await assertOwner();
  if (!z.uuid().safeParse(id).success) return;
  const postId = await startDraftFromIdea(id);
  // Already a draft (a double submit): open that one.
  redirect(postId ? `/admin/posts/${postId}` : `/admin/posts/${(await getBrainstorm(id))?.postId ?? ""}`);
}
