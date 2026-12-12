import { z } from "zod";
import { readableSlugById } from "@/lib/posts";
import { getViewer } from "@/lib/session";

/**
 * Where /admin/posts/<id> sends anyone who is not the owner (see proxy.ts and the editor page): a link to
 * the editor that was meant for readers. A real 307, so link-preview crawlers follow it too.
 * Goes to the public page only when this viewer may read the post (the one read rule); otherwise to
 * /login, exactly as for a post that does not exist, so no slug or existence leaks.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/open-post/[id]">) {
  const { id } = await ctx.params;
  const slug = z.uuid().safeParse(id).success ? await readableSlugById(id, await getViewer()) : null;
  return new Response(null, {
    status: 307,
    headers: { Location: slug ? `/writing/${encodeURIComponent(slug)}` : "/login", "Cache-Control": "private, no-store" },
  });
}
