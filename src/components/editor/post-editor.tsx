"use client";

import "@/components/post-content/prose.css";
import "./editor.css";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import DragHandle from "@tiptap/extension-drag-handle-react";
import { EditorContent, useEditor } from "@tiptap/react";
import { EMPTY_DOC, type JSONContent } from "@/lib/editor/schema";
import { ImageBubble, TableBubble, TextBubble } from "./bubble";
import { buildExtensions } from "./extensions";
import { SlashController } from "./slash";
import { SlashMenu } from "./slash-menu";

export interface PostEditorProps {
  /** A `lib/editor/schema.ts` document. Read once on mount. */
  initialContent: JSONContent;
  /** Called on every document change; the caller debounces/autosaves. */
  onChange: (doc: JSONContent) => void;
  /** True while at least one image upload is in flight. */
  onBusyChange?: (busy: boolean) => void;
  /** Endpoint receiving `multipart/form-data` with a `file` field; responds `{ url }` or `{ error }`. */
  uploadUrl?: string;
  /** Accessible name of the editing surface. Read once on mount. */
  label?: string;
  /** A short field (a few paragraphs) instead of a whole post: less empty space below the text. */
  compact?: boolean;
}

const DEFAULT_UPLOAD_URL = "/api/media";

/** Holds the newest props so the once-created editor never sees stale callbacks. */
class Latest {
  props: Pick<PostEditorProps, "onChange" | "onBusyChange"> & { uploadUrl: string };
  constructor(props: Latest["props"]) {
    this.props = props;
  }
  set(props: Latest["props"]) {
    this.props = props;
  }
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

function Editor({ initialContent, onChange, onBusyChange, uploadUrl = DEFAULT_UPLOAD_URL, label = "Post content", compact }: PostEditorProps) {
  // The editor is created once; callbacks and the upload endpoint are read through this at call time.
  const [latest] = useState(() => new Latest({ onChange, onBusyChange, uploadUrl }));
  useEffect(() => {
    latest.set({ onChange, onBusyChange, uploadUrl });
  });

  const [controller] = useState(() => new SlashController());
  const [linkRequest, setLinkRequest] = useState(0);
  const hovered = useRef<number | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    content: initialContent?.type === "doc" ? initialContent : EMPTY_DOC,
    extensions: buildExtensions({
      controller,
      upload: {
        getConfig: () => ({ uploadUrl: latest.props.uploadUrl, onBusyChange: latest.props.onBusyChange }),
      },
      onLink: () => setLinkRequest((n) => n + 1),
    }),
    editorProps: {
      attributes: {
        class: "post-content",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
      },
    },
    onUpdate: ({ editor: ed }) => latest.props.onChange(ed.getJSON()),
  });

  const addBlockBelow = () => {
    const pos = hovered.current;
    if (!editor || pos === null) return;
    const node = editor.state.doc.nodeAt(pos);
    if (!node) return;
    const chain = editor.chain().focus();
    if (node.type.name === "paragraph" && node.content.size === 0) chain.setTextSelection(pos + 1).insertContent("/").run();
    else chain.insertContentAt(pos + node.nodeSize, { type: "paragraph", content: [{ type: "text", text: "/" }] }).run();
  };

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
