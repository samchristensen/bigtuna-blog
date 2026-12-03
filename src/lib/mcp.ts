import "server-only";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { user } from "@/db/schema";
import { isConnected } from "@/lib/connections";
import { markdownUrl, postMarkdown, postSummary, queryParam, sinceParam, tagParam } from "@/lib/agents";
import { fromMarkdown } from "@/lib/editor/from-markdown";
import { toMarkdown } from "@/lib/editor/markdown";
import { WRITE_SCOPE } from "@/lib/oauth-scopes";
import { isOwnerEmail } from "@/lib/owner";
import { isBanned } from "@/lib/people";
import {
  createAgentDraft,
  findPosts,
  getPostById,
  getPostBySlug,
  listDrafts,
  PostError,
  publishReviewedDraft,
  updateAgentDraft,
  type AdminPost,
} from "@/lib/posts";
import type { Viewer } from "@/lib/session";
import { siteOrigin } from "@/lib/site-url";

/**
 * The MCP server behind /mcp (see app/mcp/route.ts, which verifies the OAuth access token first).
 * Everyone signed in gets the reading tools, which follow the read rule for their account exactly like
 * the site does. A token of the owner that carries `posts:write` also gets the drafting tools; agents
 * never change a live post and publish only a draft the owner has reviewed (see lib/posts.ts).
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
          ? "You are acting for the site owner and can draft: list_drafts, get_draft, create_draft, update_draft, publish_draft. Drafts are written in Markdown (## to #### headings, GitHub alerts > [!NOTE] / [!TIP] / [!WARNING] for callouts, GFM tables). Images cannot be uploaded here: only images already in the draft are kept. publish_draft works only after the owner has opened that exact version in the admin editor."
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
      description: "A draft's fields and body as Markdown, with its `version`: pass that version to update_draft.",
      inputSchema: z.object({ id }),
      annotations: READ_ONLY,
    },
    ({ id }) => attempt(async () => json(draftView(await draftById(id), origin))),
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
