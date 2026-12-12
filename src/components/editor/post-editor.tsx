"use client";

import "@/components/post-content/prose.css";
import "./editor.css";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Editor as TiptapEditor, EditorEvents } from "@tiptap/core";
import DragHandle from "@tiptap/extension-drag-handle-react";
import { EditorContent, useEditor } from "@tiptap/react";
import { EMPTY_DOC, type JSONContent } from "@/lib/editor/schema";
import { ImageBubble, TableBubble, TextBubble } from "./bubble";
import { buildExtensions } from "./extensions";
import { acceptedIn } from "./proposals";
import { SlashController } from "./slash";
import { SlashMenu } from "./slash-menu";

export interface PostEditorProps {
  /** A `lib/editor/schema.ts` document. Read once on mount. */
  initialContent: JSONContent;
  /** Called on every document change; the caller debounces/autosaves. */
  onChange: (doc: JSONContent, change: { byAgent: boolean }) => void;
  /** True while at least one image upload is in flight. */
  onBusyChange?: (busy: boolean) => void;
  /** Accessible name of the editing surface. Read once on mount. */
  label?: string;
  /** A short field (a few paragraphs) instead of a whole post: less empty space below the text. */
  compact?: boolean;
  /** Receives the editor once it is ready (and null when it goes away), for callers that insert content. */
  onEditor?: (editor: TiptapEditor | null) => void;
}

// Module-level so DragHandle's effect (which re-registers its ProseMirror plugin) never re-runs on re-render.
const HANDLE_POSITION = { placement: "left-start", strategy: "absolute" } as const;

const subscribeNever = () => () => {};

/**
 * Tiptap's `useEditor` draws random ids while rendering, which Next's prerender rejects. So the editor
 * only mounts on the client; the server (and hydration) render an empty placeholder of the same size.
 */
export function PostEditor(props: PostEditorProps) {
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  return mounted ? (
    <Editor {...props} />
  ) : (
    <div className={props.compact ? "post-editor pe-compact" : "post-editor"}>
      <div className="post-content pe-loading" aria-busy="true" />
    </div>
  );
}

function Editor({ initialContent, onChange, onBusyChange, onEditor, label = "Post content", compact }: PostEditorProps) {
  const [controller] = useState(() => new SlashController());
  const [linkRequest, setLinkRequest] = useState(0);
  const [contentError, setContentError] = useState(false);
  const hovered = useRef<number | null>(null);
  const [extensions] = useState(() => buildExtensions({ controller, onLink: () => setLinkRequest((n) => n + 1) }));

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    content: initialContent?.type === "doc" ? initialContent : EMPTY_DOC,
    // Without the check, Tiptap swaps a document it can't parse (an unknown node or mark) for an empty one,
    // and the first keystroke would autosave that over the stored content.
    enableContentCheck: true,
    onContentError: ({ editor: ed }) => {
      ed.setEditable(false, false); // false: no "update" event, so nothing reaches onChange
      setContentError(true);
    },
    extensions,
    editorProps: {
      attributes: {
        class: "post-content",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
      },
    },
  });

  // Callbacks live in a ref so the subscription below is made once per editor instance, not per render.
  const callbacks = useRef({ onChange, onBusyChange, onEditor });
  useEffect(() => {
    callbacks.current = { onChange, onBusyChange, onEditor };
  });

  // The document as last edited here. Under cacheComponents a page navigated away from stays mounted
  // but hidden: its effects clean up, Tiptap destroys the editor, and showing the page again builds a
  // new one from `initialContent` (the content at page load). Putting the latest document back keeps
  // the next autosave from writing that stale content over newer edits.
  const latestDoc = useRef<JSONContent | null>(null);

  useEffect(() => {
    // While a hidden page comes back, this runs once more with the destroyed instance before the new one arrives.
    if (!editor || editor.isDestroyed) return;
    const latest = latestDoc.current;
    if (latest && JSON.stringify(latest) !== JSON.stringify(editor.getJSON())) editor.commands.setContent(latest, { emitUpdate: false });
    const uploads = editor.storage.imageUpload;
    if (uploads.active > 0) callbacks.current.onBusyChange?.(true);

    const update = ({ editor: ed, transaction }: EditorEvents["update"]) => {
      // ProseMirror builds `attrs` as null-prototype objects, and a server action call silently drops
      // those: heading levels, link hrefs, image srcs and every other attr would never reach the database.
      latestDoc.current = JSON.parse(JSON.stringify(ed.getJSON())) as JSONContent;
      callbacks.current.onChange(latestDoc.current, { byAgent: acceptedIn(transaction) });
    };
    const busy = (b: boolean) => callbacks.current.onBusyChange?.(b);
    editor.on("update", update);
    editor.on("imageUploadBusy", busy);
    callbacks.current.onEditor?.(editor);
    return () => {
      callbacks.current.onEditor?.(null);
      editor.off("update", update);
      editor.off("imageUploadBusy", busy);
      // Nobody hears this editor's uploads settle any more; report idle now (re-subscribing re-reports busy).
      if (uploads.active > 0) callbacks.current.onBusyChange?.(false);
    };
  }, [editor]);

  const addBlockBelow = () => {
    const pos = hovered.current;
    if (!editor || pos === null) return;
    const node = editor.state.doc.nodeAt(pos);
    if (!node) return;
    const chain = editor.chain().focus();
    if (node.type.name === "paragraph" && node.content.size === 0) chain.setTextSelection(pos + 1).insertContent("/").run();
    else chain.insertContentAt(pos + node.nodeSize, { type: "paragraph", content: [{ type: "text", text: "/" }] }).run();
  };

  if (contentError) {
    return (
      <div className={compact ? "post-editor pe-compact" : "post-editor"}>
        <p className="pe-content-error" role="alert">
          This content has blocks the editor can&apos;t read, so editing is turned off to keep them from being
          overwritten. Nothing has been saved.
        </p>
      </div>
    );
  }

  return (
    <div className={compact ? "post-editor pe-compact" : "post-editor"}>
      {editor && (
        <>
          <EditorContent editor={editor} />
          <DragHandle
            editor={editor}
            className="pe-drag-handle"
            computePositionConfig={HANDLE_POSITION}
            onNodeChange={({ node, pos }) => {
              hovered.current = node ? pos : null;
            }}
          >
            <button
              type="button"
              className="pe-dh-btn"
              aria-label="Add block below"
              title="Add block below"
              onClick={addBlockBelow}
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                <path d="M7 2v10M2 7h10" />
              </svg>
            </button>
            <span className="pe-dh-btn pe-dh-grip" role="img" aria-label="Drag to move block" title="Drag to move block">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                <circle cx="4.5" cy="3" r="1.15" />
                <circle cx="9.5" cy="3" r="1.15" />
                <circle cx="4.5" cy="7" r="1.15" />
                <circle cx="9.5" cy="7" r="1.15" />
                <circle cx="4.5" cy="11" r="1.15" />
                <circle cx="9.5" cy="11" r="1.15" />
              </svg>
            </span>
          </DragHandle>
          <TextBubble editor={editor} linkRequest={linkRequest} />
          <TableBubble editor={editor} />
          <ImageBubble editor={editor} />
          <SlashMenu controller={controller} editor={editor} />
        </>
      )}
    </div>
  );
}
