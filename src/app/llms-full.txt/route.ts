import { llmsFull } from "@/lib/agents";
import { listVisiblePostsFull } from "@/lib/posts";
import { siteOrigin } from "@/lib/site-url";

export async function GET() {
  // Anonymous viewer: public posts only.
  return new Response(llmsFull(await listVisiblePostsFull(null), siteOrigin()), {
    headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "public, max-age=60" },
  });
}
