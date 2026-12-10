import { z } from "zod";
import { siteDescription, siteTitle } from "@/content/site";
import type { Post, Project, SeriesNav } from "@/content/types";
import { markdownHeading, markdownText, toMarkdown } from "@/lib/editor/markdown";
import type { FoundPost, PostFull } from "@/lib/posts";

/**
 * What agents read: a post as Markdown, llms.txt (index) and llms-full.txt, the JSON Feed, and the
 * summaries MCP tools return. Pure builders, like seo.ts: the caller passes posts it got through the read
 * rule (listVisiblePosts / getPostBySlug / findPosts), so nothing here can widen what is shown.
 */

export const postUrl = (slug: string, origin: string) => `${origin}/writing/${slug}`;
export const markdownUrl = (slug: string, origin: string) => `${postUrl(slug, origin)}.md`;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/* --------------------------------- queries -------------------------------- */
// Shared by /feed.json and the MCP tools.

export const sinceParam = z
  .union([z.iso.date(), z.iso.datetime({ offset: true })])
  .describe("Only posts published or changed after this: a date (2026-01-31) or a timestamp (2026-01-31T09:00:00Z).");
export const queryParam = z.string().trim().min(1).max(200).describe('Words to search for. Supports "exact phrases", -excluded and OR.');
export const tagParam = z.string().trim().min(1).max(40).describe("Only posts with this tag.");

/* -------------------------------- Markdown -------------------------------- */

/**
 * One post as a Markdown document: title, description, a short list of facts (URL, dates, tags,
 * project, series), then the body. `series` lists only the parts the viewer may read.
 */
export function postMarkdown(post: PostFull & { series?: SeriesNav | null }, origin: string): string {
  const updated = isoDay(post.modifiedAt);
  const facts = [
    `- URL: ${postUrl(post.slug, origin)}`,
    `- Published: ${post.date}${updated > post.date ? ` (updated ${updated})` : ""}`,
    post.tags.length ? `- Tags: ${post.tags.map(markdownText).join(", ")}` : null,
    `- Reading time: ${post.minutes} min`,
    post.visibility === "private" ? "- Private: shared with invited readers only." : null,
    post.project ? `- Project: ${projectLine(post.project, origin)}` : null,
    post.series ? `- Series: ${seriesLine(post.series, origin)}` : null,
  ].filter(Boolean);
  const parts = [markdownHeading(1, markdownText(post.title)), post.description ? `> ${markdownText(post.description)}` : null, facts.join("\n"), toMarkdown(post.content, origin)];
  return `${parts.filter(Boolean).join("\n\n")}\n`;
}

function projectLine(p: Project, origin: string): string {
  return [
    p.repo ? `[source](${p.repo})` : null,
    p.live ? `[live](${p.live})` : null,
    p.stack.length ? `stack: ${p.stack.map(markdownText).join(", ")}` : null,
    p.cover ? `[cover image](${origin}${p.cover})` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function seriesLine(s: SeriesNav, origin: string): string {
  const parts = s.parts.map((p, i) => (i === s.index ? `${i + 1}. ${markdownText(p.title)} (this post)` : `${i + 1}. [${markdownText(p.title)}](${markdownUrl(p.slug, origin)})`));
  return `${markdownText(s.title)}, part ${s.index + 1} of ${s.parts.length}\n${parts.map((p) => `  ${p}`).join("\n")}`;
}

/* -------------------------------- llms.txt -------------------------------- */

/** https://llmstxt.org index of the public posts. `posts` MUST be listVisiblePosts(null). */
export function llmsIndex(posts: Post[], origin: string): string {
  const entry = (p: Post) => `- [${markdownText(p.title)}](${markdownUrl(p.slug, origin)}): ${p.date}${p.description ? `. ${markdownText(p.description)}` : ""}`;
  const writing = posts.filter((p) => !p.project);
  const projects = posts.filter((p) => p.project);
  return [
    `# ${siteTitle}`,
    `> ${siteDescription}`,
    "Sam's personal site: writing and projects in one feed. Every post is Markdown at its page URL plus `.md`; the links below point there. Only public posts are listed.",
    writing.length ? `## Writing\n\n${writing.map(entry).join("\n")}` : null,
    projects.length ? `## Projects\n\n${projects.map(entry).join("\n")}` : null,
    [
      "## Feeds and tools",
      "",
      `- [Everything in one file](${origin}/llms-full.txt): every post above, in full.`,
      `- [JSON Feed](${origin}/feed.json): newest first. \`?since=2026-01-31\` (or a full timestamp) lists posts published or changed after it, \`?q=words\` searches the full text, \`?tag=name\` filters, \`?limit=\` up to 100.`,
      `- [MCP server, public](${origin}/mcp/public): Streamable HTTP, no sign-in, public posts. Tools: \`search_posts\`, \`list_posts\`, \`get_post\`, plus \`search\` and \`fetch\` (OpenAI's shape). Add it with e.g. \`claude mcp add --transport http bigtuna ${origin}/mcp/public\`; more clients at ${origin}/ ("Plug it in").`,
      `- [MCP server, private](${origin}/mcp/private): the same tools behind OAuth sign-in (Google or GitHub); signed-in readers also see the private posts they are invited to.`,
      `- [RSS](${origin}/feed.xml)`,
      `- [About](${origin}/about)`,
    ].join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n")
    .concat("\n");
}

/** llms-full.txt: the index header, then every post in full. `posts` MUST be listVisiblePostsFull(null). */
export function llmsFull(posts: PostFull[], origin: string): string {
  return [`# ${siteTitle}\n\n> ${siteDescription}\n`, ...posts.map((p) => postMarkdown(p, origin))].join("\n\n");
}

/* -------------------------------- JSON Feed ------------------------------- */

/**
 * JSON Feed 1.1 (https://jsonfeed.org/version/1.1). Like the RSS feed, items carry the description, not
 * the body; each links its Markdown as an attachment. `posts` MUST come from findPosts(null, ...).
 */
export function jsonFeed(posts: FoundPost[], origin: string) {
  return {
    version: "https://jsonfeed.org/version/1.1",
    title: siteTitle,
    home_page_url: `${origin}/`,
    feed_url: `${origin}/feed.json`,
    description: siteDescription,
    language: "en",
    authors: [{ name: "Sam", url: `${origin}/` }],
    items: posts.map((p) => {
      const url = postUrl(p.slug, origin);
      return {
        id: url,
        url,
        title: p.title,
        ...(p.description ? { summary: p.description } : {}),
        content_text: p.description || `Read “${p.title}” on ${siteTitle}.`,
        date_published: p.publishedAt.toISOString(),
        date_modified: p.modifiedAt.toISOString(),
        tags: p.tags,
        attachments: [{ url: markdownUrl(p.slug, origin), mime_type: "text/markdown", title: "Full text as Markdown" }],
        _bigtuna: { reading_minutes: p.minutes, ...(p.project ? { project: absoluteProject(p.project, origin) } : {}), ...(p.snippet ? { snippet: p.snippet } : {}) },
      };
    }),
  };
}

/* ------------------------------- MCP results ------------------------------ */

/** One post in an MCP tool result: enough to choose it, plus where to read it. */
export function postSummary(p: FoundPost, origin: string) {
  return {
    title: p.title,
    slug: p.slug,
    url: postUrl(p.slug, origin),
    markdown_url: markdownUrl(p.slug, origin),
    published: p.publishedAt.toISOString(),
    modified: p.modifiedAt.toISOString(),
    description: p.description,
    tags: p.tags,
    reading_minutes: p.minutes,
    ...(p.visibility === "private" ? { private: true } : {}),
    ...(p.project ? { project: absoluteProject(p.project, origin) } : {}),
    ...(p.snippet ? { snippet: p.snippet } : {}),
  };
}

function absoluteProject(p: Project, origin: string): Project {
  return p.cover ? { ...p, cover: `${origin}${p.cover}` } : p;
}
