import type { Editor, JSONContent } from "@tiptap/core";

/** Inserts a block at the selection: replaces an empty textblock, otherwise goes after the current block. */
export function insertBlock(editor: Editor, content: JSONContent): void {
  const { $from } = editor.state.selection;
  const pos = $from.parent.isTextblock && $from.parent.content.size > 0 ? $from.after() : $from.pos;
  editor.chain().focus().insertContentAt(pos, content).run();
}
