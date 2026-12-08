import "server-only";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { user } from "@/db/schema";
import { brainstormContext, renameIdea, saveOutline } from "@/lib/brainstorms";
import { isConnected } from "@/lib/connections";
import { markdownUrl, postMarkdown, postSummary, queryParam, sinceParam, tagParam } from "@/lib/agents";
import { fromMarkdown } from "@/lib/editor/from-markdown";
import { toMarkdown } from "@/lib/editor/markdown";
import { WRITE_SCOPE } from "@/lib/oauth-scopes";
import { isOwnerEmail } from "@/lib/owner";
import { outlineSchema, withIds } from "@/lib/outline";
import { isBanned } from "@/lib/people";
import {
  changeAgentTags,
  createAgentDraft,
  findPosts,
  getPostById,
  getPostBySlug,
  listDrafts,
  listTagUsage,
  PostError,
  publishReviewedDraft,
  renameTag,
  updateAgentDraft,
  type AdminPost,
} from "@/lib/posts";
import type { Viewer } from "@/lib/session";
import { MAX_TAGS } from "@/lib/slug";
import { siteOrigin } from "@/lib/site-url";

/**
 * The MCP server behind /mcp (see app/mcp/route.ts, which verifies the OAuth access token first).
 * Everyone signed in gets the reading tools, which follow the read rule for their account exactly like
 * the site does. A token of the owner that carries `posts:write` also gets the drafting tools; agents
 * never change a live post's text or visibility (adding tags is the one change they may make to it) and
 * publish only a draft the owner has reviewed (see lib/posts.ts).
 */

/** Who a verified access token speaks for. */
export type Agent = { viewer: Viewer; canWrite: boolean };

export type AgentCheck = { ok: true; agent: Agent } | { ok: false; status: 401 | 403; message: string };

/**
 * Runs on every MCP call, after the token's signature checks out: the token alone stays valid for up to
 * an hour, so this is what makes disconnecting an assistant (lib/connections.ts) and banning its user
 * take effect immediately. 401 makes the client sign in again; 403 does not help it.
 */
export async function checkAgent(userId: string, clientId: string, scopes: string[]): Promise<AgentCheck> {
  const [u] = await getDb().select({ id: user.id, email: user.email, name: user.name }).from(user).where(eq(user.id, userId)).limit(1);
  if (!u || !(await isConnected(u.id, clientId))) return { ok: false, status: 401, message: "This assistant was disconnected. Connect it again to continue." };
  if (await isBanned(u.email)) return { ok: false, status: 403, message: "This account can't use assistants on bigtuna.dev." };
  const viewer = { ...u, isOwner: isOwnerEmail(u.email) };
  return { ok: true, agent: { viewer, canWrite: viewer.isOwner && scopes.includes(WRITE_SCOPE) } };
}

const MAX_BODY_CHARS = 200_000;
const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

const text = (t: string): CallToolResult => ({ content: [{ type: "text", text: t }] });
const json = (v: unknown): CallToolResult => text(JSON.stringify(v, null, 2));
const failure = (message: string): CallToolResult => ({ content: [{ type: "text", text: message }], isError: true });

/** Expected failures (PostError) go back to the agent as tool errors; anything else is a bug and throws. */
async function attempt(fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof PostError) return failure(e.message);
    throw e;
  }
}

/** A slug, or a post URL (with or without `.md`), as agents tend to have one or the other. */
function slugOf(input: string): string {
  const path = input.trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
  return path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/, "");
}

export function mcpServer(agent: Agent): McpServer {
  const origin = siteOrigin();
  const { viewer } = agent;
  const server = new McpServer(
    { name: "bigtuna.dev", version: "1.0.0" },
    {
      instructions: [
        "Sam's personal site: writing and projects. Posts come back as Markdown.",
        "Reading follows the site's rules for the signed-in account: public posts, plus private posts that account is invited to. Private posts are shared with invited readers only; do not republish them.",
        agent.canWrite
          ? "You are acting for the site owner. Drafting: list_drafts, get_draft, create_draft, update_draft, set_draft_visibility, publish_draft. The writing assistant's brainstorms: get_outline, update_outline, name_idea. Tagging, on drafts and published posts: list_tags, add_tags, remove_tags, rename_tag (check list_tags first and reuse existing tags). Drafts are written in Markdown (## to #### headings, GitHub alerts > [!NOTE] / [!TIP] / [!WARNING] for callouts, GFM tables). Images cannot be uploaded here: only images already in the draft are kept. publish_draft works only after the owner has opened that exact version in the admin editor."
          : null,
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  );

  server.registerTool(
    "search_posts",
    {
      title: "Search posts",
      description: "Full-text search over the posts you may read (title, description and body), best match first. Each result has a snippet with the hits in **bold**.",
      inputSchema: z.object({ query: queryParam, tag: tagParam.optional(), limit: z.number().int().min(1).max(50).default(10) }),
      annotations: READ_ONLY,
    },
    async ({ query, tag, limit }) => json((await findPosts(viewer, { query, tag, limit })).map((p) => postSummary(p, origin))),
  );

  server.registerTool(
    "list_posts",
    {
      title: "List posts",
      description: "Posts you may read, newest first. With `since`, only posts published or changed after it, most recent change first: use it for \"what's new since ...\".",
      inputSchema: z.object({ since: sinceParam.optional(), tag: tagParam.optional(), limit: z.number().int().min(1).max(100).default(20) }),
      annotations: READ_ONLY,
    },
    async ({ since, tag, limit }) => json((await findPosts(viewer, { since: since ? new Date(since) : undefined, tag, limit })).map((p) => postSummary(p, origin))),
  );

  server.registerTool(
    "get_post",
    {
      title: "Read a post",
      description: "One post as Markdown: title, description, facts (URL, dates, tags, project, series), then the full text.",
      inputSchema: z.object({ slug: z.string().trim().min(1).max(300).describe("The post's slug, or its URL") }),
      annotations: READ_ONLY,
    },
    async ({ slug }) => {
      const post = await getPostBySlug(slugOf(slug), viewer);
      // Same answer for private and missing, as on the site.
      return post ? text(postMarkdown(post, origin)) : failure("No post you can read has that slug.");
    },
  );

  if (agent.canWrite) registerDraftTools(server, origin);
  return server;
}

const draftFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(400).describe("One or two sentences shown under the title and in feeds."),
  tags: z.array(z.string().trim().min(1).max(40)).max(12).describe("Lowercase words; replaces the draft's tags."),
  body_markdown: z
    .string()
    .max(MAX_BODY_CHARS)
    .describe("The post body in Markdown, without the title. ## to #### headings, > [!NOTE] / [!TIP] / [!WARNING] callouts, GFM tables. Replaces the whole body."),
};

function draftView(post: AdminPost, origin: string) {
  return {
    id: post.id,
    version: post.version,
    reviewed: post.reviewedVersion === post.version,
    admin_url: `${origin}/admin/posts/${post.id}`,
    title: post.title,
    description: post.description,
    tags: post.tags,
    visibility: post.visibility,
    body_markdown: toMarkdown(post.content, origin),
  };
}

/** Loads a draft for an agent; anything else (live, scheduled, missing) is refused the same way. */
async function draftById(id: string): Promise<AdminPost> {
  const post = await getPostById(id);
  if (!post || post.status !== "draft") throw new PostError("No draft with that id. Agents work on drafts only; list_drafts shows them.");
  return post;
}

function registerDraftTools(server: McpServer, origin: string) {
  const id = z.uuid().describe("The draft's id (from list_drafts or create_draft)");

  server.registerTool(
    "list_drafts",
    {
      title: "List drafts",
      description: "Unpublished drafts, most recently edited first. `reviewed` is true when the owner has opened the current version in the admin, which publish_draft requires.",
      inputSchema: z.object({}),
      annotations: READ_ONLY,
    },
    async () => json((await listDrafts()).map((d) => ({ ...d, updatedAt: d.updatedAt.toISOString(), admin_url: `${origin}/admin/posts/${d.id}` }))),
  );

  server.registerTool(
    "get_draft",
    {
      title: "Read a draft",
      description:
        "A draft's fields and body as Markdown, with its `version`: pass that version to update_draft. With `since` (a version you already read), an unchanged draft answers only { unchanged: true, version }; reread cheaply this way before talking about the text.",
      inputSchema: z.object({ id, since: z.number().int().min(0).optional().describe("The version you last read") }),
      annotations: READ_ONLY,
    },
    ({ id, since }) =>
      attempt(async () => {
        const draft = await draftById(id);
        return json(since === draft.version ? { unchanged: true, version: draft.version } : draftView(draft, origin));
      }),
  );

  server.registerTool(
    "create_draft",
    {
      title: "Create a draft",
      description: "Starts a new unpublished draft. Nobody but the owner sees it until it is published from the admin (or with publish_draft after the owner's review).",
      inputSchema: z.object({ ...draftFields, description: draftFields.description.default(""), tags: draftFields.tags.default([]) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    ({ title, description, tags, body_markdown }) =>
      attempt(async () => {
        const { id } = await createAgentDraft({ title, description, tags, content: fromMarkdown(body_markdown, { origin }) });
        return json(draftView(await draftById(id), origin));
      }),
  );

  server.registerTool(
    "update_draft",
    {
      title: "Edit a draft",
      description:
        "Replaces the fields you pass on a draft. `version` must be the one you last read (get_draft); if the draft changed since, nothing is saved and you should read it again. The text before your edit stays in the draft's history.",
      inputSchema: z.object({
        id,
        version: z.number().int().min(0),
        title: draftFields.title.optional(),
        description: draftFields.description.optional(),
        tags: draftFields.tags.optional(),
        body_markdown: draftFields.body_markdown.optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ id, version, title, description, tags, body_markdown }) =>
      attempt(async () => {
        const current = await draftById(id);
        const content = body_markdown === undefined ? undefined : fromMarkdown(body_markdown, { origin, previous: current.content });
        await updateAgentDraft(id, version, { title, description, tags, content });
        return json(draftView(await draftById(id), origin));
      }),
  );

  server.registerTool(
    "set_draft_visibility",
    {
      title: "Make a draft public or private",
      description:
        "Sets who may read a draft once it is published: public (everyone) or private (only readers the owner invites, which the owner manages in the admin). Drafts only. `version` must be the one you last read; like any edit, this needs the owner's review again before publish_draft.",
      inputSchema: z.object({ id, version: z.number().int().min(0), visibility: z.enum(["public", "private"]) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ id, version, visibility }) =>
      attempt(async () => {
        await draftById(id);
        await updateAgentDraft(id, version, { visibility });
        return json(draftView(await draftById(id), origin));
      }),
  );

  const postRef = z.string().trim().min(1).max(300).describe("A draft's id, or a published post's slug or URL");
  const tagList = (what: string) => z.array(z.string().trim().min(1).max(40)).min(1).max(MAX_TAGS).describe(what);
  // A draft has no public page yet; its slug may still be a placeholder.
  const tagged = (r: { id: string; slug: string; status: string; tags: string[] }) =>
    json({ status: r.status, tags: r.tags, ...(r.status === "draft" ? {} : { url: `${origin}/writing/${r.slug}` }), admin_url: `${origin}/admin/posts/${r.id}` });
  const TAG_EFFECTS = "On a published post the change shows at once. On a draft it clears the owner's review, so publish_draft needs another look.";

  server.registerTool(
    "list_tags",
    {
      title: "List tags",
      description:
        "Every tag in use, with how many published and draft posts carry it. Use it before tagging, to reuse existing tags and to spot near-duplicates (fix those with rename_tag). list_posts with `tag` shows the published posts that carry one.",
      inputSchema: z.object({}),
      annotations: READ_ONLY,
    },
    async () => json(await listTagUsage()),
  );

  server.registerTool(
    "add_tags",
    {
      title: "Add tags to a post",
      description: `Adds tags to a draft or a published post, keeping its other tags. At most ${MAX_TAGS} tags per post. ${TAG_EFFECTS}`,
      inputSchema: z.object({ post: postRef, tags: tagList("Tags to add (lowercase words; prefer existing ones from list_tags)") }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    ({ post, tags }) => attempt(async () => tagged(await changeAgentTags(slugOf(post), { add: tags }))),
  );

  server.registerTool(
    "remove_tags",
    {
      title: "Remove tags from a post",
      description: `Removes tags from a draft or a published post, keeping its other tags. A tag no post uses any more is deleted. ${TAG_EFFECTS}`,
      inputSchema: z.object({ post: postRef, tags: tagList("Tags to remove") }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    ({ post, tags }) => attempt(async () => tagged(await changeAgentTags(slugOf(post), { remove: tags }))),
  );

  server.registerTool(
    "rename_tag",
    {
      title: "Rename or merge a tag",
      description:
        "Renames a tag on every post that has it (published and drafts). If the new name is already a tag, the two merge. Use it to normalize near-duplicates (\"js\" and \"javascript\"). Clears the owner's review of affected drafts.",
      inputSchema: z.object({ from: z.string().trim().min(1).max(40), to: z.string().trim().min(1).max(40) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    ({ from, to }) => attempt(async () => json(await renameTag(from, to))),
  );

  registerOutlineTools(server);

  server.registerTool(
    "publish_draft",
    {
      title: "Publish a reviewed draft",
      description:
        "Publishes a draft, only if the owner has opened its current version in the admin editor since the last change (list_drafts shows `reviewed`). Otherwise send the owner the draft's admin_url to review first.",
      inputSchema: z.object({ id }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    ({ id }) =>
      attempt(async () => {
        await draftById(id);
        const { slug, publishedAt } = await publishReviewedDraft(id);
        return json({ published: true, url: `${origin}/writing/${slug}`, markdown_url: markdownUrl(slug, origin), published_at: publishedAt.toISOString() });
      }),
  );
}

/**
 * The writing assistant's tools (its agents run in Kerby and call these as the owner). A brainstorm is an
 * idea or a post being planned, with an outline; its id is the agent's `brainstorm_id`. A draft's outline
 * lives in the document as headings with outline notes, which the owner's editor writes: update_outline
 * saves the outline with the brainstorm and the editor applies it in place (it never edits a draft's text
 * here, which would make the owner's next save refuse).
 */
function registerOutlineTools(server: McpServer) {
  const brainstormId = z.uuid().describe("The brainstorm's id (your brainstorm_id)");
  const missing = () => failure("No brainstorm with that id.");

  server.registerTool(
    "get_outline",
    {
      title: "Read a brainstorm's outline",
      description:
        "What a brainstorm is about and its current outline, with section ids. `kind` is idea (a free-standing idea, its outline beside the chat), draft (the outline lives in the draft: read the text with get_draft and `post_id`) or post (published or scheduled; read it with get_post).",
      inputSchema: z.object({ brainstorm_id: brainstormId }),
      annotations: READ_ONLY,
    },
    async ({ brainstorm_id }) => {
      const context = await brainstormContext(brainstorm_id);
      if (!context) return missing();
      return json(context.kind === "idea" ? context : { kind: context.kind, post_id: context.postId, title: context.title, outline: context.outline });
    },
  );

  server.registerTool(
    "update_outline",
    {
      title: "Rewrite a brainstorm's outline",
      description:
        "Replaces the outline. Send the whole outline every time, in order. Keep each existing section's id so it is changed in place (in a draft, with the writer's text under it); leave the id out for a new section. A section left out is removed (in a draft only its outline note goes; the writer's text stays). Answers the saved outline with every section's id.",
      inputSchema: z.object({ brainstorm_id: brainstormId, sections: outlineSchema }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ brainstorm_id, sections }) => {
      const context = await brainstormContext(brainstorm_id);
      if (!context) return missing();
      const outline = withIds(sections);
      // A draft's outline reaches the document only through the writer's editor: now if it is open and
      // following this turn, otherwise offered the next time the draft opens.
      const draft = context.kind === "draft";
      await saveOutline(brainstorm_id, outline, { pending: draft });
      return json({
        saved: true,
        outline,
        ...(draft && { note: "Saved. The writer's editor writes it into the draft: at once if the draft is open in the editor, otherwise the writer is offered it when they next open the draft. Do not claim it is in the draft already." }),
      });
    },
  );

  server.registerTool(
    "name_idea",
    {
      title: "Name an idea",
      description: "Gives a free-standing idea a short working name, shown in the writer's list of ideas. Ideas only: a draft goes by its own title.",
      inputSchema: z.object({ brainstorm_id: brainstormId, title: z.string().trim().min(1).max(120) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ brainstorm_id, title }) => {
      const context = await brainstormContext(brainstorm_id);
      if (!context) return missing();
      if (context.kind !== "idea") return failure("This brainstorm is a post already; it goes by the post's title.");
      await renameIdea(brainstorm_id, title);
      return json({ saved: true, title });
    },
  );
}
