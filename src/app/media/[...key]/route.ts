import { MEDIA_URL_RE } from "@/lib/editor/schema";
import { mediaAccess } from "@/lib/posts";
import { getViewer } from "@/lib/session";
import { getImage } from "@/lib/storage";

export async function GET(_req: Request, ctx: RouteContext<"/media/[...key]">) {
  const { key } = await ctx.params;
  const path = key.join("/");
  if (!MEDIA_URL_RE.test(`/media/${path}`)) return new Response("Not found", { status: 404 });

  // An image is served only if a post the viewer can read contains it (see mediaAccess).
  const access = await mediaAccess(`/media/${path}`, await getViewer());
  if (!access.allowed) return new Response("Not found", { status: 404 });

  const image = await getImage(path).catch(() => null);
  if (!image) return new Response("Not found", { status: 404 });

  return new Response(image.body, {
    headers: {
      "Content-Type": image.contentType,
      ...(image.length ? { "Content-Length": String(image.length) } : {}),
      // Shared caches may keep only images that belong to a public post. Browsers keep them for a year;
      // the Railway CDN (s-maxage wins there) for an hour, so images of a post made private or deleted
      // stop being served from the edge within an hour without a purge (docs/operations.md, "CDN").
      "Cache-Control": access.cacheable ? "public, max-age=31536000, s-maxage=3600, immutable" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
