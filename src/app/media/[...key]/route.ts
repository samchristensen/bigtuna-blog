import { getImage } from "@/lib/storage";

// Phase 3 gates images that belong to private posts here; until then every image is public.
export async function GET(_req: Request, ctx: RouteContext<"/media/[...key]">) {
  const { key } = await ctx.params;
  const path = key.join("/");
  if (!/^\d{4}-\d{2}\/[\w-]+\.(png|jpe?g|webp|gif|avif)$/.test(path)) return new Response("Not found", { status: 404 });

  const image = await getImage(path).catch(() => null);
  if (!image) return new Response("Not found", { status: 404 });

  return new Response(image.body, {
    headers: {
      "Content-Type": image.contentType,
      ...(image.length ? { "Content-Length": String(image.length) } : {}),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
