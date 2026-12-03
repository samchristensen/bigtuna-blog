import type { MetadataRoute } from "next";
import { siteOrigin } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  return {
    // /md is the internal target of /writing/<slug>.md; /mcp and /oauth are for agents, not crawlers.
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api", "/md/", "/mcp", "/oauth"] },
    sitemap: `${siteOrigin()}/sitemap.xml`,
  };
}
