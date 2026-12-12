"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { SITE_LINE_MAX } from "@/content/site";
import { isLive } from "@/lib/access";
import type { ActionResult } from "@/lib/action-result";
import { clearConversation, createIdea, deleteIdea, getBrainstorm, postBrainstorm, renameIdea, saveOutline, startDraftFromIdea } from "@/lib/brainstorms";
import { banCommentAuthor, unbanEmail } from "@/lib/comments";
import type { ProposedEdit } from "@/lib/edits";
import { hasBeats, MEDIA_URL_RE, type JSONContent } from "@/lib/editor/schema";
import { inviteEmail, sendEmail } from "@/lib/email";
import { addGroupMember, createGroup, deleteGroup, GroupError, removeGroupMember, setCommentVisibility } from "@/lib/groups";
import { outlineSchema } from "@/lib/outline";
import { addPerson, attachPersonToUser, detachPersonFromUser, PersonError, removePerson } from "@/lib/people";
import { createDraft, createSeries, deletePost, getPostById, markReviewed, PostError, publishPost, savePost, schedulePost, unpublishPost } from "@/lib/posts";
import { decideEdits, getRevision, listRevisions, previousRevision, recordBaseline, restoreRevision, startAgentReview } from "@/lib/revisions";
import { assertOwner, Unauthorized } from "@/lib/session";
import { saveSiteContent } from "@/lib/site-content";
import { siteOrigin } from "@/lib/site-url";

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
const siteLine = z.string().trim().min(1, "Lines can't be empty.").max(SITE_LINE_MAX);
const siteContentSchema = z.object({
  homeIntro: contentSchema,
  homeMore: contentSchema,
  about: contentSchema,
  greeting: siteLine,
  aboutCardTitle: siteLine,
  footerTagline: siteLine,
});

const saveSchema = textSchema.extend({
  author: z.enum(["human", "agent"]).default("human"),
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
    if (e instanceof PostError || e instanceof PersonError || e instanceof GroupError) return { ok: false, error: e.message };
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
  return guarded(async () => {
    const current = await markReviewed(id, version);
    // The text as the owner found it is kept before their first save changes it (see recordBaseline).
    if (current) await recordBaseline(id);
    return { current };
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
    await sendEmail(inviteEmail(to.data, { title: post.title, url: `${siteOrigin()}/writing/${post.slug}` }), { ownerInitiated: true });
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

const iso = <T extends { createdAt: Date; updatedAt: Date; publishedAt: Date | null }>(r: T) => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  publishedAt: r.publishedAt?.toISOString() ?? null,
});

export async function listRevisionsAction(postId: string) {
  if (!z.uuid().safeParse(postId).success) return { ok: false, error: "Invalid post." } as const;
  return guarded(async () => ({ revisions: (await listRevisions(postId)).map(iso) }));
}

export async function getRevisionAction(postId: string, revisionId: string) {
  if (!z.uuid().safeParse(postId).success || !z.uuid().safeParse(revisionId).success) return { ok: false, error: "Invalid revision." } as const;
  return guarded(async () => {
    const r = await getRevision(postId, revisionId);
    if (!r) throw new PostError("That revision no longer exists.");
    return { revision: iso(r), previous: await previousRevision(postId, revisionId) };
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

const proposedEditsSchema = z
  .array(z.object({ id: z.string().min(1).max(100), find: z.string().min(1).max(2000), replace: z.string().max(4000), why: z.string().max(200).optional() }))
  .min(1)
  .max(100);

/** The assistant proposed edits: keeps the owner's text as a version and records the edits in an agent version. */
export async function startAgentReviewAction(postId: string, edits: ProposedEdit[]) {
  const parsed = proposedEditsSchema.safeParse(edits);
  if (!z.uuid().safeParse(postId).success || !parsed.success) return { ok: false, error: "Invalid edits." } as const;
  return guarded(async () => await startAgentReview(postId, parsed.data));
}

const decisionsSchema = z
  .array(z.object({ id: z.string().min(1).max(100), status: z.enum(["accepted", "rejected", "stale"]) }))
  .max(100);

/** Records what became of proposed edits (only pending ones change). */
export async function decideEditsAction(postId: string, decisions: { id: string; status: "accepted" | "rejected" | "stale" }[]) {
  const parsed = decisionsSchema.safeParse(decisions);
  if (!z.uuid().safeParse(postId).success || !parsed.success) return { ok: false, error: "Invalid decision." } as const;
  return guarded(async () => {
    await decideEdits(postId, parsed.data);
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

export async function attachPersonAction(input: unknown) {
  const parsed = z.object({ email: emailSchema, userId: z.string().min(1).max(100) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick a person and an account." } as const;
  return guarded(async () => {
    await attachPersonToUser(parsed.data.email, parsed.data.userId);
    return {};
  });
}

export async function detachPersonAction(email: string) {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return { ok: false, error: "Invalid email address." } as const;
  return guarded(async () => {
    await detachPersonFromUser(parsed.data);
    return {};
  });
}

/* ---------------------------------- groups --------------------------------- */

export async function createGroupAction(name: string) {
  const parsed = z.string().max(200).safeParse(name);
  if (!parsed.success) return { ok: false, error: "Give the group a name (up to 40 characters)." } as const;
  return guarded(async () => {
    await createGroup(parsed.data);
    return {};
  });
}

export async function deleteGroupAction(id: string) {
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid group." } as const;
  return guarded(async () => {
    await deleteGroup(id);
    return {};
  });
}

export async function addGroupMemberAction(groupId: string, email: string) {
  const parsed = emailSchema.safeParse(email);
  if (!z.uuid().safeParse(groupId).success || !parsed.success) return { ok: false, error: "Enter a valid email address." } as const;
  return guarded(async () => {
    await addGroupMember(groupId, parsed.data);
    return {};
  });
}

export async function removeGroupMemberAction(groupId: string, email: string) {
  const parsed = emailSchema.safeParse(email);
  if (!z.uuid().safeParse(groupId).success || !parsed.success) return { ok: false, error: "Invalid member." } as const;
  return guarded(async () => {
    await removeGroupMember(groupId, parsed.data);
    return {};
  });
}

/** Hides a comment from the public (optionally showing it to some groups), or shows it to everyone again. */
export async function setCommentVisibilityAction(commentId: string, input: unknown) {
  const parsed = z.object({ restricted: z.boolean(), groupIds: z.array(z.uuid()).max(50) }).safeParse(input);
  if (!z.uuid().safeParse(commentId).success || !parsed.success) return { ok: false, error: "Invalid comment." } as const;
  return guarded(async () => {
    if (!(await setCommentVisibility(commentId, parsed.data))) throw new PostError("That comment no longer exists.");
    return {};
  });
}

/* -------------------------------- site copy -------------------------------- */

export async function saveSiteContentAction(input: unknown) {
  const parsed = siteContentSchema.safeParse(input);
  if (!parsed.success) {
    const lineError = parsed.error.issues.find((i) => i.message === "Lines can't be empty.");
    return { ok: false, error: lineError ? "The greeting, card heading and footer line can't be empty." : "That content is invalid or too large." } as const;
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
    const { id, messages, outline } = await postBrainstorm(postId);
    return { brainstorm: { id, messages, outline } };
  });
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

export async function clearConversationAction(id: string) {
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Invalid conversation." } as const;
  return guarded(async () => {
    await clearConversation(id);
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
