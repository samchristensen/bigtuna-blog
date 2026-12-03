import { z } from "zod";
import { jsonFeed, queryParam, sinceParam, tagParam } from "@/lib/agents";
import { findPosts } from "@/lib/posts";
import { siteOrigin } from "@/lib/site-url";

const feedQuery = z.object({
  since: sinceParam.optional(),
  q: queryParam.optional(),
  tag: tagParam.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

/** JSON Feed of public posts; `?since=`, `?q=`, `?tag=`, `?limit=` (see llmsIndex). */
export async function GET(req: Request) {
  const parsed = feedQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) return Response.json({ error: z.prettifyError(parsed.error) }, { status: 400 });
  const { since, q, tag, limit } = parsed.data;
  // Anonymous viewer: the feed is public, so private and draft posts can never appear in it.
  const posts = await findPosts(null, { query: q, tag, since: since ? new Date(since) : undefined, limit });
  return new Response(JSON.stringify(jsonFeed(posts, siteOrigin())), {
    headers: {
      "Content-Type": "application/feed+json; charset=utf-8",
      // Short, so a post made private disappears from shared caches quickly.
      "Cache-Control": "public, max-age=60",
    },
  });
}
