/**
 * What changed between two versions of a post, as rows the Versions panel can show: the title, the
 * description, then one row per "line" of the content. Pure: no DOM, no React.
 *
 * Lines: every text block with text (paragraph, heading, code block, a paragraph in a list item, a
 * blockquote, a callout or a table cell) is one line; its `block` says where it sits. Callout text counts
 * as "quote". A hard break reads as "\n". Empty blocks are skipped. Block-level atoms are placeholders
 * ("[Image: alt]", "[Embed: url]", "[Divider]", block "media"). Outline notes (`beat`) are skipped
 * entirely: they are never part of what readers get.
 *
 * Lines are aligned with a longest common subsequence on (block, level, text). Then a run of removed
 * lines followed by added lines is paired in order into `changed` rows (a word diff inside), but only
 * when the two texts share enough words; otherwise they stay removed + added.
 */
import type { JSONContent } from "@/lib/editor/schema";
import { diffSegments, type Segment } from "@/lib/edits";

/** The text of a version: what the server's `RevisionText` holds. */
export type VersionText = { title: string; description: string; content: JSONContent };

export type DiffBlock = "title" | "description" | "heading" | "paragraph" | "list" | "quote" | "code" | "table" | "media";

export type DiffRow = {
  kind: "same" | "added" | "removed" | "changed";
  block: DiffBlock;
  level?: number;
  /** The text (for `changed`: the new text). */
  text?: string;
  /** `changed` rows: the word diff from the old text to the new. */
  segments?: Segment[];
  /** `changed` rows whose block type or heading level differs from before. */
  was?: { block: DiffBlock; level?: number };
};

type Line = { block: DiffBlock; level?: number; text: string };

const inlineText = (node: JSONContent): string =>
  (node.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : c.type === "hardBreak" ? "\n" : "")).join("");

/** The lines of a document, in order. */
export function docLines(doc: JSONContent): Line[] {
  const out: Line[] = [];
  const walk = (node: JSONContent, ctx: DiffBlock) => {
    switch (node.type) {
      case "beat":
        return;
      case "paragraph":
      case "codeBlock":
      case "heading": {
        const text = inlineText(node);
        if (!text.trim()) return;
        if (node.type === "heading") out.push({ block: "heading", level: Number(node.attrs?.level) || 2, text });
        else out.push({ block: node.type === "codeBlock" ? "code" : ctx, text });
        return;
      }
      case "image":
        out.push({ block: "media", text: `[Image${node.attrs?.alt ? `: ${node.attrs.alt}` : ""}]` });
        return;
      case "embed":
        out.push({ block: "media", text: `[Embed: ${node.attrs?.url ?? ""}]` });
        return;
      case "horizontalRule":
        out.push({ block: "media", text: "[Divider]" });
        return;
      case "bulletList":
      case "orderedList":
      case "listItem":
        return node.content?.forEach((c) => walk(c, "list"));
      case "blockquote":
      case "callout":
        return node.content?.forEach((c) => walk(c, "quote"));
      case "table":
      case "tableRow":
      case "tableHeader":
      case "tableCell":
        return node.content?.forEach((c) => walk(c, "table"));
      default:
        return node.content?.forEach((c) => walk(c, ctx));
    }
  };
  walk(doc, "paragraph");
  return out;
}

const key = (l: Line) => `${l.block}|${l.level ?? ""}|${l.text}`;

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Share of words two texts have in common, relative to the longer one. */
function similarity(a: string, b: string): number {
  const wa = words(a);
  const wb = words(b);
  if (wa.length === 0 && wb.length === 0) return a === b ? 1 : 0;
  const counts = new Map<string, number>();
  for (const w of wa) counts.set(w, (counts.get(w) ?? 0) + 1);
  let shared = 0;
  for (const w of wb) {
    const n = counts.get(w) ?? 0;
    if (n > 0) {
      shared++;
      counts.set(w, n - 1);
    }
  }
  return shared / Math.max(wa.length, wb.length);
}

const SIMILAR = 0.3;

const asRow = (kind: "added" | "removed", l: Line): DiffRow => ({ kind, block: l.block, ...(l.level ? { level: l.level } : {}), text: l.text });

function pairRun(removed: Line[], added: Line[], out: DiffRow[]) {
  const n = Math.min(removed.length, added.length);
  for (let i = 0; i < n; i++) {
    const [r, a] = [removed[i], added[i]];
    if (similarity(r.text, a.text) >= SIMILAR) {
      const row: DiffRow = { kind: "changed", block: a.block, ...(a.level ? { level: a.level } : {}), text: a.text, segments: diffSegments(r.text, a.text) };
      if (r.block !== a.block || r.level !== a.level) row.was = { block: r.block, ...(r.level ? { level: r.level } : {}) };
      out.push(row);
    } else {
      out.push(asRow("removed", r), asRow("added", a));
    }
  }
  removed.slice(n).forEach((l) => out.push(asRow("removed", l)));
  added.slice(n).forEach((l) => out.push(asRow("added", l)));
}

function diffLines(a: Line[], b: Line[]): DiffRow[] {
  const ka = a.map(key);
  const kb = b.map(key);
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) lcs[i][j] = ka[i] === kb[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  const out: DiffRow[] = [];
  let removed: Line[] = [];
  let added: Line[] = [];
  const flush = () => {
    pairRun(removed, added, out);
    removed = [];
    added = [];
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && ka[i] === kb[j]) {
      flush();
      out.push({ kind: "same", block: b[j].block, ...(b[j].level ? { level: b[j].level } : {}), text: b[j].text });
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && lcs[i + 1][j] >= lcs[i][j + 1])) removed.push(a[i++]);
    else added.push(b[j++]);
  }
  flush();
  return out;
}

function fieldRow(block: "title" | "description", before: string | null, after: string): DiffRow | null {
  if (before === null) return after || block === "title" ? { kind: "added", block, text: after } : null;
  if (before === after) return before || block === "title" ? { kind: "same", block, text: after } : null;
  if (!before) return { kind: "added", block, text: after };
  if (!after) return { kind: "removed", block, text: before };
  return { kind: "changed", block, text: after, segments: diffSegments(before, after) };
}

/** The rows that turn `before` into `after` (everything is `added` when there is no `before`). */
export function diffDocs(before: VersionText | null, after: VersionText): DiffRow[] {
  const head = [fieldRow("title", before?.title ?? null, after.title), fieldRow("description", before?.description ?? null, after.description)];
  return [...head.filter((r): r is DiffRow => r !== null), ...diffLines(before ? docLines(before.content) : [], docLines(after.content))];
}
