/**
 * GitHub flavoured Markdown to stored post JSON: the inverse of ./markdown.ts, for drafts written by agents.
 * The result holds only what `schema.ts` allows, under the renderers' policy: links only through `safeHref`
 * (site links made relative again), images only from our uploads, raw HTML dropped (a `<br>` is a hard break,
 * which is how ./markdown.ts writes line breaks in table cells). Pure: no DOM, no React.
 */
import type { Blockquote, Definition, List, Nodes, Paragraph, PhrasingContent, RootContent, Table } from "mdast";
import { fromMarkdown as parseMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { EMPTY_DOC, MEDIA_URL_RE, parseEmbedUrl, safeHref, youtubeId, type CalloutKind, type JSONContent } from "./schema";

export type FromMarkdownOptions = {
  /** The site origin (`https://bigtuna.dev`); links and images under it become site-relative. */
  origin: string;
  /** The post's current document: images it already has keep their recorded pixel size. */
  previous?: JSONContent;
};

export function fromMarkdown(markdown: string, opts: FromMarkdownOptions): JSONContent {
  const tree = parseMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const ctx: Ctx = {
    source: markdown,
    origin: opts.origin.replace(/\/+$/, ""),
    definitions: new Map(),
    sizes: new Map(),
  };
  collectDefinitions(tree, ctx.definitions);
  collectSizes(opts.previous, ctx.sizes);
  const content = blocks(tree.children, ctx);
  return content.length ? { type: "doc", content } : structuredClone(EMPTY_DOC);
}

type Ctx = {
  source: string;
  origin: string;
  definitions: Map<string, Definition>;
  sizes: Map<string, { width: number; height: number }>;
};

/** GitHub alert labels; IMPORTANT and CAUTION fold into our nearest kinds. */
const ALERTS: Record<string, CalloutKind> = { note: "note", tip: "tip", important: "note", warning: "warning", caution: "warning" };
const ALERT_RE = /^\[!(\w+)\][ \t]*(?:\n|$)/;
const CELL_ATTRS = { colspan: 1, rowspan: 1, colwidth: null };

/* ---------- blocks ---------- */

function blocks(nodes: RootContent[], ctx: Ctx): JSONContent[] {
  return nodes.flatMap((n) => block(n, ctx));
}

/** Content for a node that needs at least one block. */
function someBlocks(content: JSONContent[]): JSONContent[] {
  return content.length ? content : [{ type: "paragraph" }];
}

function block(node: RootContent, ctx: Ctx): JSONContent[] {
  switch (node.type) {
    case "paragraph":
      return paragraph(node.children, ctx, true);
    case "heading": {
      const content = tidy(inline(node.children, ctx, {}).filter((n) => n.type !== "image"));
      const level = node.depth <= 2 ? 2 : node.depth === 3 ? 3 : 4;
      return content.length ? [{ type: "heading", attrs: { level }, content }] : [];
    }
    case "list":
      return [list(node, ctx)];
    case "blockquote":
      return [quote(node, ctx)];
    case "code":
      return [{ type: "codeBlock", attrs: { language: node.lang || null }, ...(node.value ? { content: [{ type: "text", text: node.value }] } : {}) }];
    case "thematicBreak":
      return [{ type: "horizontalRule" }];
    case "table":
      return [table(node, ctx)];
    default:
      // html, definitions, footnote definitions: nothing to show.
      return [];
  }
}

/**
 * A paragraph's inline content. Images are blocks in the schema, so each one splits the paragraph. A paragraph
 * that is only a `[YouTube video](…)` link or an autolink is an embed (when `embeds`), as ./markdown.ts writes them.
 */
function paragraph(children: PhrasingContent[], ctx: Ctx, embeds: boolean): JSONContent[] {
  const only = children.length === 1 ? children[0] : undefined;
  if (embeds && only?.type === "link" && only.children.length === 1 && only.children[0].type === "text") {
    const text = only.children[0].value;
    const parsed = parseEmbedUrl(only.url);
    if (parsed && text === "YouTube video" && youtubeId(only.url)) return [{ type: "embed", attrs: { url: parsed.url, provider: "youtube" } }];
    if (parsed && text === only.url) return [{ type: "embed", attrs: { url: parsed.url, provider: "link" } }];
  }
  const out: JSONContent[] = [];
  let run: JSONContent[] = [];
  const flush = () => {
    const content = tidy(run);
    if (content.length) out.push({ type: "paragraph", content });
    run = [];
  };
  for (const node of inline(children, ctx, {})) {
    if (node.type === "image") {
      flush();
      out.push(node);
    } else run.push(node);
  }
  flush();
  return out;
}

function list(node: List, ctx: Ctx): JSONContent {
  const content = node.children.map((item): JSONContent => {
    const [first, ...rest] = item.children;
    // The first paragraph of an item is its text, never an embed.
    const body = first?.type === "paragraph" ? [...paragraph(first.children, ctx, false), ...blocks(rest, ctx)] : blocks(item.children, ctx);
    if (body[0]?.type !== "paragraph") body.unshift({ type: "paragraph" });
    return { type: "listItem", content: body };
  });
  return node.ordered ? { type: "orderedList", attrs: { start: node.start ?? 1 }, content } : { type: "bulletList", content };
}

/** A blockquote, or a callout when its first line is a GitHub alert label (`[!NOTE]`), written as such. */
function quote(node: Blockquote, ctx: Ctx): JSONContent {
  const [first, ...rest] = node.children;
  const head = first?.type === "paragraph" ? first.children[0] : undefined;
  // `\[!NOTE]` reads as the same text but is a literal, not a label: the source must show the bracket itself.
  if (first?.type === "paragraph" && head?.type === "text" && ctx.source.startsWith("[!", head.position?.start.offset ?? -1)) {
    const label = ALERT_RE.exec(head.value);
    const key = label?.[1].toLowerCase() ?? "";
    if (label && Object.hasOwn(ALERTS, key)) {
      const body: Paragraph = { type: "paragraph", children: [{ ...head, value: head.value.slice(label[0].length) }, ...first.children.slice(1)] };
      return { type: "callout", attrs: { kind: ALERTS[key] }, content: someBlocks(blocks([body, ...rest], ctx)) };
    }
  }
  return { type: "blockquote", content: someBlocks(blocks(node.children, ctx)) };
}

/** First row is the header; rows are padded or cut to its width, as GFM reads them. */
function table(node: Table, ctx: Ctx): JSONContent {
  const width = node.children[0]?.children.length ?? 0;
  return {
    type: "table",
    content: node.children.map((row, r) => ({
      type: "tableRow",
      content: Array.from({ length: width }, (_, c) => ({
        type: r === 0 ? "tableHeader" : "tableCell",
        attrs: { ...CELL_ATTRS },
        content: someBlocks(paragraph(row.children[c]?.children ?? [], ctx, false)),
      })),
    })),
  };
}

/* ---------- inline ---------- */

type Marks = { link?: string; bold?: true; italic?: true; strike?: true };

/** Text, hard breaks and images (still to be split out) in order. */
function inline(nodes: PhrasingContent[], ctx: Ctx, marks: Marks): JSONContent[] {
  return nodes.flatMap((node): JSONContent[] => {
    switch (node.type) {
      case "text":
        return [text(node.value.replace(/[ \t]*\r?\n[ \t]*/g, " "), marks)];
      case "break":
        return [{ type: "hardBreak" }];
      case "strong":
        return inline(node.children, ctx, { ...marks, bold: true });
      case "emphasis":
        return inline(node.children, ctx, { ...marks, italic: true });
      case "delete":
        return inline(node.children, ctx, { ...marks, strike: true });
      // Code excludes every other mark in the editor schema.
      case "inlineCode":
        return [{ type: "text", text: node.value.replace(/\r?\n/g, " "), marks: [{ type: "code" }] }];
      case "link":
        return inline(node.children, ctx, linkMarks(node.url, marks, ctx));
      case "linkReference": {
        const def = ctx.definitions.get(node.identifier);
        return inline(node.children, ctx, def ? linkMarks(def.url, marks, ctx) : marks);
      }
      case "image":
        return image(node.url, node.alt, node.title, ctx);
      case "imageReference": {
        const def = ctx.definitions.get(node.identifier);
        return def ? image(def.url, node.alt, def.title, ctx) : [];
      }
      case "html":
        return /^<br\s*\/?>$/i.test(node.value) ? [{ type: "hardBreak" }] : [];
      default:
        // footnote references
        return [];
    }
  });
}

function linkMarks(url: string, marks: Marks, ctx: Ctx): Marks {
  const safe = safeHref(url);
  if (!safe) return marks;
  const local = safe.href.startsWith(`${ctx.origin}/`) ? safeHref(safe.href.slice(ctx.origin.length)) : null;
  return { ...marks, link: (local ?? safe).href };
}

/** Marks in the editor schema's order (link has the highest priority there). */
function text(value: string, marks: Marks): JSONContent {
  const list: NonNullable<JSONContent["marks"]> = [];
  if (marks.link !== undefined) list.push({ type: "link", attrs: { href: marks.link } });
  if (marks.bold) list.push({ type: "bold" });
  if (marks.italic) list.push({ type: "italic" });
  if (marks.strike) list.push({ type: "strike" });
  return list.length ? { type: "text", text: value, marks: list } : { type: "text", text: value };
}

/** One of our uploads (absolute on `origin` or a bare path), with the size `previous` recorded for it. */
function image(url: string, alt: string | null | undefined, title: string | null | undefined, ctx: Ctx): JSONContent[] {
  const src = url.startsWith(`${ctx.origin}/`) ? url.slice(ctx.origin.length) : url;
  if (!MEDIA_URL_RE.test(src)) return [];
  return [{ type: "image", attrs: { src, alt: alt || null, title: title ?? null, ...ctx.sizes.get(src) } }];
}

/** Merges adjacent text with the same marks, drops empty text, trims whitespace and breaks at both ends. */
function tidy(nodes: JSONContent[]): JSONContent[] {
  const out: JSONContent[] = [];
  for (const node of nodes) {
    if (node.type === "text" && !node.text) continue;
    const prev = out.at(-1);
    if (node.type === "text" && prev?.type === "text" && JSON.stringify(prev.marks) === JSON.stringify(node.marks)) prev.text += node.text!;
    else out.push(node);
  }
  for (const end of [0, -1] as const) {
    for (let n = out.at(end); n; n = out.at(end)) {
      if (n.type === "text") n.text = end === 0 ? n.text!.trimStart() : n.text!.trimEnd();
      if (n.type === "text" && n.text) break;
      if (end === 0) out.shift();
      else out.pop();
    }
  }
  return out;
}

/* ---------- collection ---------- */

/** Definitions apply document-wide wherever they sit; the first one of a label wins. */
function collectDefinitions(node: Nodes, out: Map<string, Definition>): void {
  if (node.type === "definition" && !out.has(node.identifier)) out.set(node.identifier, node);
  if ("children" in node) for (const child of node.children) collectDefinitions(child, out);
}

function collectSizes(node: JSONContent | undefined, out: Map<string, { width: number; height: number }>): void {
  if (!node || typeof node !== "object") return;
  const { src, width, height } = node.attrs ?? {};
  if (node.type === "image" && typeof src === "string" && !out.has(src) && isPixels(width) && isPixels(height)) out.set(src, { width, height });
  if (Array.isArray(node.content)) for (const child of node.content) collectSizes(child, out);
}

function isPixels(v: unknown): v is number {
  return Number.isInteger(v) && (v as number) > 0;
}
