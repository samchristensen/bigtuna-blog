import type { MetadataRoute } from "next";
import { siteDescription, siteTitle } from "@/content/site";
import type { Post } from "@/content/types";

/**
 * Feed and sitemap builders. They are pure and take the post list from the caller, which MUST be
 * `listVisiblePosts(null)` (public published posts only); nothing here can widen what is listed.
 */

const FEED_LIMIT = 30;
const STATIC_PAGES = ["/", "/writing", "/about", "/privacy"];

// Control characters other than tab/newline/CR are illegal in XML 1.0.
const ILLEGAL_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;

function xmlEscape(s: string) {
  return s
    .replace(ILLEGAL_XML, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

const postDate = (p: Post) => new Date(`${p.date}T00:00:00Z`);

/**
 * RSS 2.0. Each item carries the title, the post's description and a link, not the full body: the
 * feed stays small, images (which are access-checked) never need absolute URLs, and readers click
 * through to the site's own rendering.
 */
export function renderFeed(posts: Post[], origin: string, now: Date): string {
  const items = posts.slice(0, FEED_LIMIT).map((p) => {
    const url = `${origin}/writing/${p.slug}`;
    return [
      "    <item>",
      `      <title>${xmlEscape(p.title)}</title>`,
      `      <link>${xmlEscape(url)}</link>`,
      `      <guid isPermaLink="true">${xmlEscape(url)}</guid>`,
      `      <pubDate>${postDate(p).toUTCString()}</pubDate>`,
      `      <description>${xmlEscape(p.description || `Read “${p.title}” on bigtuna.dev.`)}</description>`,
      ...p.tags.map((t) => `      <category>${xmlEscape(t)}</category>`),
      "    </item>",
    ].join("\n");
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${xmlEscape(siteTitle)}</title>`,
    `    <link>${xmlEscape(origin)}/</link>`,
    `    <description>${xmlEscape(siteDescription)}</description>`,
    "    <language>en</language>",
    `    <lastBuildDate>${now.toUTCString()}</lastBuildDate>`,
    `    <atom:link href="${xmlEscape(origin)}/feed.xml" rel="self" type="application/rss+xml"/>`,
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

export function sitemapEntries(posts: Post[], origin: string): MetadataRoute.Sitemap {
  return [
    ...STATIC_PAGES.map((path) => ({ url: `${origin}${path === "/" ? "" : path}` })),
    ...posts.map((p) => ({ url: `${origin}/writing/${p.slug}`, lastModified: postDate(p) })),
  ];
}
