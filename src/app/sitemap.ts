import type { MetadataRoute } from "next";
import { listVisiblePosts } from "@/lib/posts";
import { sitemapEntries } from "@/lib/seo";
import { siteOrigin } from "@/lib/site-url";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Anonymous viewer: only public published posts are listed.
  return sitemapEntries(await listVisiblePosts(null), siteOrigin());
}
