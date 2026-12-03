import { postMarkdown } from "@/lib/agents";
import { getPostBySlug } from "@/lib/posts";
import { getViewer } from "@/lib/session";
import { siteOrigin } from "@/lib/site-url";

/**
 * A post as Markdown, for agents. Served at /writing/<slug>.md, and at /writing/<slug> to clients that
 * ask for text/markdown (rewrites in next.config.ts). Same read rule as the page: the signed-in viewer
 * sees what they may read, and a private post looks exactly like a missing one.
 */
export async function GET(_req: Request, ctx: RouteContext<"/md/[slug]">) {
  const { slug } = await ctx.params;
  const post = await getPostBySlug(slug, await getViewer());
  // Per viewer, and on the same URL as the HTML page: never in a shared cache.
  const headers = { "Cache-Control": "private, no-cache", Vary: "Accept, Cookie" };
  if (!post) return new Response("Not found\n", { status: 404, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(postMarkdown(post, siteOrigin()), { headers: { ...headers, "Content-Type": "text/markdown; charset=utf-8" } });
}
