import { listVisiblePosts } from "@/lib/posts";
import { renderFeed } from "@/lib/seo";
import { siteOrigin } from "@/lib/site-url";

export async function GET() {
  // Anonymous viewer: the feed is public, so private and draft posts can never appear in it.
  const xml = renderFeed(await listVisiblePosts(null), siteOrigin(), new Date());
  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      // Short, so a post made private disappears from shared caches quickly.
      "Cache-Control": "public, max-age=60",
    },
  });
}
