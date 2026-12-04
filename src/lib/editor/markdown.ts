/**
 * Markdown (GitHub flavoured) rendering of stored posts, for agents and other plain-text readers.
 * Same policy as the HTML renderer (components/post-content): images only from our uploads, links only
 * through `safeHref`, http(s) embeds only; unknown nodes keep their children, unknown marks are ignored,
 * invalid input renders nothing. Site-relative URLs become absolute against `origin` because the text is
 * read away from the site. Pure: no DOM, no React.
 */
import { asCalloutKind, MEDIA_URL_RE, safeHref, youtubeId, type JSONContent } from "./schema";

export function toMarkdown(doc: JSONContent, origin: string): string {
  if (!doc || typeof doc !== "object" || doc.type !== "doc") return "";
  return blocks(doc.content, origin);
}

/** `text` escaped so Markdown shows it literally inside a line (titles, descriptions, tags). */
export function markdownText(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/[\\`*[\]<~|]/g, "\\$&")
    .replace(/&(?=#?\w+;)/g, "\\&")
    .replace(/_/g, (_m, i: number, s: string) => (WORD.test(s[i - 1] ?? "") && WORD.test(s[i + 1] ?? "") ? "_" : "\\_"));
}

/** One ATX heading line. A trailing ` #` would read as a closing sequence, so it is escaped. */
export function markdownHeading(level: number, text: string): string {
  return `${"#".repeat(level)} ${text.replace(/(\s)(#+)$/, "$1\\$2")}`;
}

const WORD = /[\p{L}\p{N}]/u;
const isNode = (n: unknown): n is JSONContent => !!n && typeof n === "object";
const isInline = (n: JSONContent) => n.type === "text" || n.type === "hardBreak";
const isList = (n: JSONContent) => n.type === "bulletList" || n.type === "orderedList";

/* ---------- blocks ---------- */

/**
 * Blocks separated by blank lines. `tight` puts a list straight under the block before it (list items) when
 * the list can interrupt a paragraph: a bullet or `1.` list whose first item has text. Any other list right
 * under a paragraph would read as more of the paragraph, so it keeps the blank line.
 */
function blocks(nodes: JSONContent[] | undefined, origin: string, tight = false): string {
  if (!Array.isArray(nodes)) return "";
  let out = "";
  let prev: JSONContent | undefined;
  for (const node of nodes) {
    if (!isNode(node)) continue;
    const md = block(node, origin);
    if (!md) continue;
    if (out) {
      // Two lists of one kind in a row would read as one list.
      if (isList(node) && node.type === prev?.type) out += "\n\n<!-- -->";
      out += tight && isList(node) && /^(?:-|1\.) \S/.test(md) ? "\n" : "\n\n";
    }
    out += md;
    prev = node;
  }
  return out;
}

function block(node: JSONContent, origin: string): string {
  switch (node.type) {
    case "paragraph":
    case "text":
    case "hardBreak":
      return paragraph(inline(node.type === "paragraph" ? node.content : [node], origin, "\\\n"));
    case "heading": {
      const text = inline(node.content, origin, " ").trim();
      return text ? markdownHeading(clamp(Number(node.attrs?.level), 2, 4), text) : "";
    }
    case "bulletList":
      return list(node, origin, () => "- ");
    case "orderedList": {
      const start = Number(node.attrs?.start);
      const first = Number.isInteger(start) && start >= 0 ? start : 1;
      return list(node, origin, (i) => `${first + i}. `);
    }
    case "blockquote":
      return quote(blocks(node.content, origin));
    case "callout": {
      const body = blocks(node.content, origin);
      // The body goes on the line under the label only when it starts with a paragraph; anything else after a
      // paragraph line could read as its continuation (a `3.` list) or turn it into a heading (`---`).
      const first = (Array.isArray(node.content) ? node.content : []).find((n) => isNode(n) && block(n, origin));
      const gap = first?.type === "paragraph" ? "\n" : "\n\n";
      return quote(`[!${asCalloutKind(node.attrs?.kind).toUpperCase()}]${body ? gap + body : ""}`);
    }
    case "codeBlock":
      return codeBlock(node);
    case "horizontalRule":
      return "---";
    case "image":
      return image(node, origin);
    case "table":
      return table(node, origin);
    case "embed":
      return embed(node);
    case "beat":
      // An outline note: the owner's planning, never part of the text (see ./schema.ts).
      return "";
    default:
      // Unknown node (and a stray listItem or table part): keep its content.
      return Array.isArray(node.content) && node.content.some((n) => isNode(n) && isInline(n))
        ? paragraph(inline(node.content, origin, "\\\n"))
        : blocks(node.content, origin);
  }
}

function paragraph(text: string): string {
  return text
    .replace(/^(?:\\\n|\s)+|(?:\\\n|\s)+$/g, "")
    .split("\n")
    .map(escapeLineStart)
    .join("\n");
}

/** A line of text that Markdown would otherwise read as a block marker (heading, quote, list, setext underline). */
function escapeLineStart(line: string): string {
  const s = line.replace(/^[ \t]+/, "");
  const ordered = /^(\d{1,9})([.)])(?=[ \t]|$)/.exec(s);
  if (ordered) return `${ordered[1]}\\${ordered[2]}${s.slice(ordered[0].length)}`;
  return /^(?:#{1,6}(?:[ \t]|$)|>|[-+](?:[ \t]|$)|=+[ \t]*$|-+[ \t]*$)/.test(s) ? `\\${s}` : s;
}

function list(node: JSONContent, origin: string, marker: (i: number) => string): string {
  const items = (Array.isArray(node.content) ? node.content : []).filter(isNode).map((item, i) => {
    const m = marker(i);
    const body = item.type === "listItem" ? blocks(item.content, origin, true) : block(item, origin);
    return (m + indent(body, m.length)).trimEnd();
  });
  // A blank line inside any item makes the list loose; keep the items apart then so it reads consistently.
  return items.join(items.some((t) => t.includes("\n\n")) ? "\n\n" : "\n");
}

function indent(text: string, n: number): string {
  const pad = " ".repeat(n);
  return text.replace(/\n(?=.)/g, `\n${pad}`);
}

function quote(text: string): string {
  return text
    .split("\n")
    .map((l) => (l ? `> ${l}` : ">"))
    .join("\n");
}

function codeBlock(node: JSONContent): string {
  const code = textOf(node);
  const raw = typeof node.attrs?.language === "string" ? node.attrs.language.trim() : "";
  const lang = /^[\w+#.-]+$/.test(raw) ? raw : "";
  const fence = "`".repeat(Math.max(3, longestRun(code, "`") + 1));
  return `${fence}${lang}\n${code}${code && !code.endsWith("\n") ? "\n" : ""}${fence}`;
}

function image(node: JSONContent, origin: string): string {
  const src = typeof node.attrs?.src === "string" ? node.attrs.src : "";
  if (!MEDIA_URL_RE.test(src)) return "";
  const alt = typeof node.attrs?.alt === "string" ? markdownText(node.attrs.alt) : "";
  const title = typeof node.attrs?.title === "string" ? node.attrs.title.replace(/\s+/g, " ").trim() : "";
  return `![${alt}](${origin}${src}${title ? ` "${title.replace(/["\\]/g, "\\$&").replace(/&(?=#?\w+;)/g, "\\&")}"` : ""})`;
}

function embed(node: JSONContent): string {
  const url = typeof node.attrs?.url === "string" ? node.attrs.url.trim() : "";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "";
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
  const id = node.attrs?.provider === "youtube" ? youtubeId(url) : null;
  return id ? `[YouTube video](https://www.youtube.com/watch?v=${id})` : `<${parsed.toString()}>`;
}

/** GFM table; the first row is the header. Spanned cells repeat as empty cells so columns stay aligned. */
function table(node: JSONContent, origin: string): string {
  const rows = (Array.isArray(node.content) ? node.content : []).filter(isNode);
  const grid: string[][] = rows.map(() => []);
  rows.forEach((row, r) => {
    let c = 0;
    for (const cell of (Array.isArray(row.content) ? row.content : []).filter(isNode)) {
      while (grid[r][c] !== undefined) c++;
      const cols = span(cell.attrs?.colspan);
      const rowsSpanned = Math.min(span(cell.attrs?.rowspan), rows.length - r);
      for (let dr = 0; dr < rowsSpanned; dr++) {
        for (let dc = 0; dc < cols; dc++) grid[r + dr][c + dc] = dr === 0 && dc === 0 ? cellText(cell, origin) : "";
      }
      c += cols;
    }
  });
  const width = Math.max(0, ...grid.map((r) => r.length));
  if (width === 0) return "";
  const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  return [line(grid[0]), line(Array(width).fill("---")), ...grid.slice(1).map(line)].join("\n");
}

function cellText(cell: JSONContent, origin: string): string {
  return blocks(cell.content, origin)
    .replace(/\\?\n+/g, "<br>")
    .replace(/(?<!\\)\|/g, "\\|")
    .trim();
}

/* ---------- inline ---------- */

type Mark = { type: "bold" | "italic" | "strike" | "link"; href?: string };

/** Outer to inner. Code is not here: each code run is a complete span inside the others. */
const MARK_ORDER: Mark["type"][] = ["bold", "italic", "strike", "link"];
const OPENERS: Record<Mark["type"], string> = { bold: "**", italic: "*", strike: "~~", link: "[" };

/**
 * Text runs with their marks. Marks shared with the previous run stay open, so `**a [b](u)**` comes out
 * whole rather than as one span per run. `br` is what a hard break becomes (a space in headings).
 */
function inline(nodes: JSONContent[] | undefined, origin: string, br: string): string {
  let out = "";
  const open: Mark[] = [];
  const closeFrom = (k: number) => {
    if (open.length <= k) return;
    // Delimiters must hug the text: trailing spaces move outside the closers.
    const ws = /[ \t]*$/.exec(out)![0];
    out = out.slice(0, out.length - ws.length);
    for (let i = open.length - 1; i >= k; i--) {
      const m = open[i];
      out += m.type === "link" ? `](${m.href})` : OPENERS[m.type];
    }
    open.length = k;
    out += ws;
  };

  for (const node of flatten(nodes)) {
    if (node.type === "hardBreak") {
      closeFrom(0);
      out += br;
      continue;
    }
    const raw = (node.text ?? "").replace(/\n/g, " ");
    const { marks, code } = marksOf(node, origin);
    let k = 0;
    while (k < open.length && k < marks.length && open[k].type === marks[k].type && open[k].href === marks[k].href) k++;
    closeFrom(k);
    // Whitespace never opens a mark: a delimiter next to a space does not open or close.
    if (!code && raw.trim() === "") {
      out += raw;
      continue;
    }
    let body = code ? codeSpan(raw) : markdownText(raw);
    if (k < marks.length) {
      const lead = /^[ \t]*/.exec(body)![0];
      out += lead;
      body = body.slice(lead.length);
      for (const m of marks.slice(k)) {
        // `!` straight before a link would make it an image.
        if (m.type === "link" && out.endsWith("!")) out = `${out.slice(0, -1)}\\!`;
        out += OPENERS[m.type];
      }
      open.push(...marks.slice(k));
    }
    out += body;
  }
  closeFrom(0);
  return out;
}

/** Text and hard breaks in order; an unknown inline node contributes its children. */
function flatten(nodes: JSONContent[] | undefined): JSONContent[] {
  if (!Array.isArray(nodes)) return [];
  return nodes.filter(isNode).flatMap((n) => (n.type === "text" ? (n.text ? [n] : []) : n.type === "hardBreak" ? [n] : flatten(n.content)));
}

function marksOf(node: JSONContent, origin: string): { marks: Mark[]; code: boolean } {
  const marks: Mark[] = [];
  let code = false;
  for (const m of node.marks ?? []) {
    if (m?.type === "code") code = true;
    else if (m?.type === "link") {
      const safe = typeof m.attrs?.href === "string" ? safeHref(m.attrs.href) : null;
      if (safe) marks.push({ type: "link", href: linkTarget(safe.href, origin) });
    } else if (m?.type === "bold" || m?.type === "italic" || m?.type === "strike") marks.push({ type: m.type });
  }
  marks.sort((a, b) => MARK_ORDER.indexOf(a.type) - MARK_ORDER.indexOf(b.type));
  return { marks, code };
}

/** Absolute for site paths; characters that would end a Markdown link destination are percent-encoded. */
function linkTarget(href: string, origin: string): string {
  const abs = href.startsWith("/") ? origin + href : href;
  return abs.replace(/[\s()<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
}

function codeSpan(text: string): string {
  const fence = "`".repeat(longestRun(text, "`") + 1);
  const pad = text.startsWith("`") || text.endsWith("`") || (text.startsWith(" ") && text.endsWith(" ") && text.trim() !== "") ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

/* ---------- helpers ---------- */

function textOf(node: JSONContent): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  return (Array.isArray(node.content) ? node.content.filter(isNode) : []).map(textOf).join("");
}

function longestRun(text: string, ch: string): number {
  let best = 0;
  let run = 0;
  for (const c of text) {
    run = c === ch ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

function clamp(n: number, min: number, max: number): number {
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : min;
}

/** A colspan/rowspan: at least 1, capped so a hostile value cannot blow up the table. */
function span(v: unknown): number {
  const n = Number(v);
  return Number.isInteger(n) && n > 1 ? Math.min(n, 20) : 1;
}
