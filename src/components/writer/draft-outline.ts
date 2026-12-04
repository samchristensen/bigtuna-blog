import type { Editor } from "@tiptap/core";
import type { JSONContent } from "@/lib/editor/schema";
import { applyOutline, type Outline, withBeatIds } from "@/lib/outline";

const same = (a: JSONContent, b: JSONContent) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Makes the editor's document `next` by replacing only the run of top-level blocks that differ, in one
 * transaction: the owner's cursor (when outside that run) and undo history survive, and an edit is one undo.
 */
function replaceChanged(editor: Editor, next: JSONContent) {
  const before = editor.getJSON().content ?? [];
  const after = next.content ?? [];
  let start = 0;
  while (start < before.length && start < after.length && same(before[start], after[start])) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start && same(before[before.length - 1 - end], after[after.length - 1 - end])) end++;
  if (start === before.length && start === after.length) return;

  const doc = editor.state.doc;
  let from = 0;
  for (let i = 0; i < start; i++) from += doc.child(i).nodeSize;
  let to = from;
  for (let i = start; i < before.length - end; i++) to += doc.child(i).nodeSize;
  const content = after.slice(start, after.length - end);
  if (content.length) editor.chain().insertContentAt({ from, to }, content).run();
  else editor.chain().deleteRange({ from, to }).run();
}

/** The draft, after giving any outline note without a section id one (notes written before ids existed). */
export function draftWithBeatIds(editor: Editor): JSONContent {
  const doc = editor.getJSON();
  const fixed = withBeatIds(doc);
  if (fixed !== doc) replaceChanged(editor, fixed);
  return fixed;
}

/** Writes the assistant's outline into the draft in place (see applyOutline). */
export function writeOutline(editor: Editor, outline: Outline) {
  replaceChanged(editor, applyOutline(draftWithBeatIds(editor), outline));
}
