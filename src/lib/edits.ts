/**
 * Edits the writing assistant proposes to a post's text, which the owner accepts or rejects one by one.
 *
 * The model never counts characters: an edit quotes the text it changes (`find`, plain text as it reads,
 * inside one paragraph, heading or code block, and matching exactly once in the post) and says what it
 * becomes (`replace`). Positions exist only here, worked out against the document on screen when the
 * proposal arrives (`locate`), and an edit is shown and applied as a word-level diff of the two strings
 * (`diffSegments`, `editOps`), so adding a period inserts one character and keeps the formatting around it.
 * Text inside outline notes (`beat`) is never matched: the model does not see it.
 *
 * Pure: the server checks a proposal against the draft as JSON (`checkEdits`); the editor resolves it
 * against its ProseMirror document (`locate`, `textAt`, `editOps`). Both read text the same way.
 */
import type { Node as PMNode } from "@tiptap/pm/model";
import { z } from "zod";
import type { JSONContent } from "@/lib/editor/schema";

export const MAX_EDITS = 40;

export const editInputSchema = z.object({
  find: z
    .string()
    .min(1)
    .max(2000)
    .describe("The exact text to change, as it reads (no Markdown syntax), within one paragraph or heading, with enough words around the change to appear only once in the post."),
  replace: z
    .string()
    .max(4000)
    .refine((s) => !s.includes("\n"), "No line breaks: one edit stays inside one paragraph.")
    .describe("What that text becomes. Repeat the unchanged words around the change exactly."),
  why: z.string().trim().max(200).optional().describe("A few words on why, shown to the writer (\"typo\", \"missing word\", \"run-on sentence\")."),
});

export type EditInput = z.infer<typeof editInputSchema>;
/** An edit that passed `checkEdits`, with an id the editor tracks it by. */
export type ProposedEdit = EditInput & { id: string };
export type EditProblem = { find: string; reason: string };

/** What became of a proposed edit: still shown, taken, turned down, or gone because the owner changed its text. */
export type EditStatus = "pending" | "accepted" | "rejected" | "stale";
/** A proposed edit as an agent version records it (post_revisions.edits). */
export type EditRecord = ProposedEdit & { status: EditStatus };

/** Text blocks: the nodes edits are matched inside (the same set as ProseMirror's `isTextblock` in our schema). */
const TEXTBLOCKS = new Set(["paragraph", "heading", "codeBlock"]);

function inlineText(node: JSONContent): string {
  return (node.content ?? []).map((c) => (c.type === "text" ? (c.text ?? "") : c.type === "hardBreak" ? "\n" : "")).join("");
}

/** Plain text of every text block outside outline notes, in document order (a hard break reads as "\n"). */
export function textblockTexts(doc: JSONContent): string[] {
  const out: string[] = [];
  const walk = (node: JSONContent) => {
    if (node.type === "beat") return;
    if (node.type && TEXTBLOCKS.has(node.type)) {
      out.push(inlineText(node));
      return;
    }
    node.content?.forEach(walk);
  };
  walk(doc);
  return out;
}

/** Start offsets of every occurrence of `find` in `text`, overlapping ones included. */
function occurrences(text: string, find: string): number[] {
  const at: number[] = [];
  for (let i = text.indexOf(find); i !== -1; i = text.indexOf(find, i + 1)) at.push(i);
  return at;
}

export const NOT_FOUND =
  "Not found. Quote the text exactly as it reads in the post, within one paragraph or heading, without Markdown syntax (no **, _, [](), # or >).";
export const ambiguous = (n: number) => `Appears ${n} times. Quote more of the words around it so it matches once.`;

/**
 * Splits a proposal into the edits that can be shown (each `find` matches exactly once, changes
 * something, and does not overlap an earlier edit) and the problems to tell the model about.
 */
export function checkEdits(doc: JSONContent, edits: EditInput[]): { ok: EditInput[]; problems: EditProblem[] } {
  const blocks = textblockTexts(doc);
  const ok: EditInput[] = [];
  const problems: EditProblem[] = [];
  const taken: { block: number; from: number; to: number }[] = [];
  for (const edit of edits) {
    if (edit.find === edit.replace) {
      problems.push({ find: edit.find, reason: "The replacement is the same as the text: nothing to change." });
      continue;
    }
    const hits = blocks.flatMap((text, block) => occurrences(text, edit.find).map((from) => ({ block, from, to: from + edit.find.length })));
    if (hits.length === 0) problems.push({ find: edit.find, reason: NOT_FOUND });
    else if (hits.length > 1) problems.push({ find: edit.find, reason: ambiguous(hits.length) });
    else if (taken.some((t) => t.block === hits[0].block && t.from < hits[0].to && hits[0].from < t.to)) {
      problems.push({ find: edit.find, reason: "Overlaps another edit in this proposal. Combine the two into one edit." });
    } else {
      taken.push(hits[0]);
      ok.push(edit);
    }
  }
  return { ok, problems };
}

/* ------------------------------- word diff ------------------------------- */

export type Segment = { kind: "same" | "del" | "ins"; text: string };

/** Words, runs of spaces, and single punctuation marks: the units a diff keeps or changes. */
const tokens = (s: string) => s.match(/[\p{L}\p{N}_'’]+|\s+|[^\p{L}\p{N}_'’\s]/gu) ?? [];

/**
 * A word-level diff from `before` to `after` (longest common subsequence of tokens). Joining the
 * same+del segments gives `before`, same+ins gives `after`. Within each change, the deletion comes first.
 */
export function diffSegments(before: string, after: string): Segment[] {
  const a = tokens(before);
  const b = tokens(after);
  // Trim the common prefix and suffix first: most edits touch a word or two of a sentence.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const am = a.slice(start, a.length - end);
  const bm = b.slice(start, b.length - end);

  // lcs[i][j]: length of the LCS of am[i..] and bm[j..].
  const lcs = Array.from({ length: am.length + 1 }, () => new Array<number>(bm.length + 1).fill(0));
  for (let i = am.length - 1; i >= 0; i--) {
    for (let j = bm.length - 1; j >= 0; j--) lcs[i][j] = am[i] === bm[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  const out: Segment[] = [];
  const push = (kind: Segment["kind"], text: string) => {
    const last = out[out.length - 1];
    if (last?.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  push("same", a.slice(0, start).join(""));
  let i = 0;
  let j = 0;
  const dels: string[] = [];
  const inss: string[] = [];
  const flush = () => {
    if (dels.length) push("del", dels.join(""));
    if (inss.length) push("ins", inss.join(""));
    dels.length = 0;
    inss.length = 0;
  };
  while (i < am.length || j < bm.length) {
    if (i < am.length && j < bm.length && am[i] === bm[j]) {
      flush();
      push("same", am[i]);
      i++;
      j++;
    } else if (j >= bm.length || (i < am.length && lcs[i + 1][j] >= lcs[i][j + 1])) dels.push(am[i++]);
    else inss.push(bm[j++]);
  }
  flush();
  push("same", a.slice(a.length - end).join(""));
  return out.filter((s) => s.text !== "");
}

/* ----------------------------- the editor side ---------------------------- */

const inBeat = (doc: PMNode, pos: number) => {
  const $pos = doc.resolve(pos);
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === "beat") return true;
  return false;
};

/** A text block's text as `textblockTexts` reads it. Inline content is one position per character or hard break. */
function blockText(block: PMNode): string {
  let s = "";
  block.forEach((child) => {
    s += child.isText ? child.text! : child.type.name === "hardBreak" ? "\n" : "￼";
  });
  return s;
}

/**
 * Where `find` is in the document: the positions around its one occurrence, or why there is none.
 * Text blocks inside outline notes are skipped.
 */
export function locate(doc: PMNode, find: string): { from: number; to: number } | "missing" | "ambiguous" {
  const hits: { from: number; to: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "beat") return false;
    if (!node.isTextblock) return true;
    for (const at of occurrences(blockText(node), find)) hits.push({ from: pos + 1 + at, to: pos + 1 + at + find.length });
    return false;
  });
  return hits.length === 1 ? hits[0] : hits.length === 0 ? "missing" : "ambiguous";
}

/** The text between two positions inside one text block outside outline notes, else null. */
export function textAt(doc: PMNode, from: number, to: number): string | null {
  if (from < 0 || to > doc.content.size || from > to) return null;
  const $from = doc.resolve(from);
  const $to = doc.resolve(to);
  if (!$from.parent.isTextblock || $from.parent !== $to.parent || inBeat(doc, from)) return null;
  const start = $from.start();
  return blockText($from.parent).slice(from - start, to - start);
}

export type EditOp = { kind: "del"; from: number; to: number } | { kind: "ins"; at: number; text: string };

/**
 * The steps that turn `find`, starting at `from`, into `replace`, as positions in the document before
 * any of them is applied, in document order. Apply them through a transaction's mapping.
 */
export function editOps(from: number, find: string, replace: string): EditOp[] {
  const ops: EditOp[] = [];
  let at = from;
  for (const seg of diffSegments(find, replace)) {
    if (seg.kind === "ins") ops.push({ kind: "ins", at, text: seg.text });
    else {
      if (seg.kind === "del") ops.push({ kind: "del", from: at, to: at + seg.text.length });
      at += seg.text.length;
    }
  }
  return ops;
}
