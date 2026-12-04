/**
 * Contract shared by the editor (client), the renderer (server), and the data layer.
 * Posts are stored as Tiptap/ProseMirror JSON (`JSONContent`). Pure TypeScript: no DOM, no React.
 *
 * Node types in a stored post:
 *   doc, paragraph, text, hardBreak
 *   heading        attrs { level: 2 | 3 | 4 }   (h1 is the post title, never inside content)
 *   bulletList, orderedList (attrs { start }), listItem
 *   blockquote
 *   codeBlock      attrs { language: string | null }, one text child
 *   horizontalRule
 *   image          attrs { src, alt, title, width?, height? }   src is one of our uploads: a same-origin path
 *                  matching `MEDIA_URL_RE` ("/media/YYYY-MM/<name>.<ext>"). The editor parses nothing else
 *                  and the renderer drops any other src. width/height are the intrinsic pixel size
 *                  (positive integers, from the upload) or absent/null on images stored before they were
 *                  recorded or whose header was unreadable
 *   table, tableRow, tableHeader, tableCell      attrs { colspan, rowspan, colwidth }   (colwidth is kept for
 *                  prosemirror-tables but not rendered: columns are not resizable, tables lay out by content)
 *   callout        attrs { kind: CalloutKind }, content: block+   (an unknown kind reads as "note")
 *   embed          attrs { url, provider: EmbedProvider }  (atom)
 *   beat           attrs { section: string | null }, content: block+   An outline note from the writing assistant
 *                  ("in this part, cover X"); `section` is its outline section's id (lib/outline.ts), the
 *                  heading right before it is that section's heading.
 *                  Drafts only: never rendered, never in Markdown, and a post holding one can't be published,
 *                  scheduled, or saved while live (`hasBeats`), because its text would reach search.
 * Marks: bold, italic, strike, code, link (attrs { href })
 *
 * Two renderers read this contract: components/post-content (HTML) and ./markdown.ts (Markdown for agents).
 * A new node or mark needs a case in both.
 */
import type { JSONContent } from "@tiptap/core";

export type { JSONContent };

export const EMPTY_DOC: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };

export type CalloutKind = "note" | "tip" | "warning";

/** Display label of each callout kind, in menu order. */
export const CALLOUT_LABELS: Record<CalloutKind, string> = { note: "Note", tip: "Tip", warning: "Warning" };

/** A stored callout `kind`, or "note" for anything that is not one of ours (own keys only, never inherited ones). */
export function asCalloutKind(value: unknown): CalloutKind {
  return typeof value === "string" && Object.hasOwn(CALLOUT_LABELS, value) ? (value as CalloutKind) : "note";
}

export type EmbedProvider = "youtube" | "link";

export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"] as const;
/** Shape of every URL `putImage` returns; anything else is not one of our uploads. */
export const MEDIA_URL_RE = /^\/media\/\d{4}-\d{2}\/[\w-]+\.(png|jpe?g|webp|gif|avif)$/;

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"]);

/** Extracts a YouTube video id from watch/embed/shorts/youtu.be URLs, or null. */
export function youtubeId(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  let id: string | null = null;
  if (u.hostname === "youtu.be") id = u.pathname.slice(1).split("/")[0] || null;
  else if (YOUTUBE_HOSTS.has(u.hostname)) {
    if (u.pathname === "/watch") id = u.searchParams.get("v");
    else {
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/?]+)/);
      id = m ? m[1] : null;
    }
  }
  return id && /^[\w-]{6,20}$/.test(id) ? id : null;
}

/** Classifies a pasted URL. Returns null for anything that is not http(s). */
export function parseEmbedUrl(raw: string): { url: string; provider: EmbedProvider } | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  return { url: u.toString(), provider: youtubeId(u.toString()) ? "youtube" : "link" };
}

export type SafeHref = { kind: "internal" | "external" | "mailto"; href: string };

/** Only http(s), mailto and same-site relative (`/x`, `#x`) hrefs pass. Both renderers drop any other link. */
export function safeHref(raw: string): SafeHref | null {
  const href = raw.trim().replace(/[\u0000-\u001f\u007f]/g, "");
  if (!href) return null;
  if (href.startsWith("#")) return { kind: "internal", href };
  if (href.startsWith("/")) {
    return href.startsWith("//") || href.includes("\\") ? null : { kind: "internal", href };
  }
  if (/^mailto:/i.test(href)) return { kind: "mailto", href };
  try {
    const u = new URL(href);
    if (u.protocol === "https:" || u.protocol === "http:") return { kind: "external", href: u.toString() };
  } catch {
    /* not absolute */
  }
  return null;
}

/** Concatenated text of a document, blocks and hard breaks separated by newlines. */
function plainText(node: JSONContent | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  const inner = (node.content ?? []).map(plainText);
  return node.type === "doc" ? inner.join("\n") : inner.join(node.content?.[0]?.type === "text" ? "" : "\n");
}

/** Reading time at ~220 wpm, minimum 1. */
export function readingMinutes(doc: JSONContent | undefined): number {
  const words = plainText(doc).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

/** True when the document still holds outline notes (`beat` nodes), which only drafts may. */
export function hasBeats(node: JSONContent | undefined): boolean {
  if (!node || typeof node !== "object") return false;
  return node.type === "beat" || (Array.isArray(node.content) && node.content.some(hasBeats));
}

/** True when a document has nothing to show (only empty paragraphs). */
export function isEmptyDoc(doc: JSONContent): boolean {
  return !doc.content?.some((n) => n.type !== "paragraph" || (n.content?.length ?? 0) > 0);
}
