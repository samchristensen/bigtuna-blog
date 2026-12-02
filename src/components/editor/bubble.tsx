"use client";

import { useEffect, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Editor } from "@tiptap/core";
import { NodeSelection, PluginKey, TextSelection } from "@tiptap/pm/state";
import { CellSelection } from "@tiptap/pm/tables";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";

/** Normalises user input to an http(s), mailto, site-relative (`/path`) or anchor (`#id`) href, or null when it is none. */
function normalizeHref(input: string): string | null {
  const raw = input.trim();
  if (!raw || /\s/.test(raw)) return null;
  if (/^(\/(?![/\\])|#)[^\\]*$/.test(raw)) return raw;
  if (/^mailto:[^@\s]+@[^@\s]+\.[^@\s]+$/i.test(raw)) return raw;
  if (/^[^@\s/:]+@[^@\s/:]+\.[^@\s/:]+$/.test(raw)) return `mailto:${raw}`;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : /^[a-z][a-z0-9+.-]*:/i.test(raw) ? "" : `https://${raw}`;
  if (!withScheme) return null;
  try {
    const url = new URL(withScheme);
    const web = url.protocol === "https:" || url.protocol === "http:";
    return web && (url.hostname.includes(".") || url.hostname === "localhost") ? url.toString() : null;
  } catch {
    return null;
  }
}

function Button({
  label,
  pressed,
  disabled,
  onClick,
  children,
  className,
}: {
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={className ? `pe-tb ${className}` : "pe-tb"}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

const Divider = () => <i className="pe-tb-sep" role="separator" aria-orientation="vertical" />;

const textKey = new PluginKey("textBubble");
const tableKey = new PluginKey("tableBubble");
const imageKey = new PluginKey("imageBubble");

function useRepositionOn(editor: Editor, pluginKey: PluginKey, dep: unknown) {
  useEffect(() => {
    if (editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta(pluginKey, "updatePosition"));
  }, [editor, pluginKey, dep]);
}

/* ---------- text selection ---------- */

export function TextBubble({ editor, linkRequest }: { editor: Editor; linkRequest: number }) {
  const [linkMode, setLinkMode] = useState(false);
  const [seenRequest, setSeenRequest] = useState(linkRequest);
  if (seenRequest !== linkRequest) {
    setSeenRequest(linkRequest);
    setLinkMode(true);
  }
  useRepositionOn(editor, textKey, linkMode);

  const options = useMemo(
    () => ({ placement: "top" as const, offset: 8, flip: true, shift: { padding: 8 }, onHide: () => setLinkMode(false) }),
    [],
  );

  return (
    <BubbleMenu
      editor={editor}
      pluginKey={textKey}
      className="pe-toolbar"
      role="toolbar"
      aria-label="Format selection"
      updateDelay={0}
      options={options}
      shouldShow={({ editor: ed, state }) => {
        const { selection } = state;
        if (!ed.isEditable || !(selection instanceof TextSelection) || selection.empty) return false;
        if (ed.isActive("codeBlock")) return false;
        return state.doc.textBetween(selection.from, selection.to, " ").trim().length > 0;
      }}
    >
      {linkMode ? <LinkForm editor={editor} onDone={() => setLinkMode(false)} /> : <TextButtons editor={editor} onLink={() => setLinkMode(true)} />}
    </BubbleMenu>
  );
}

function TextButtons({ editor, onLink }: { editor: Editor; onLink: () => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({
      bold: ed.isActive("bold"),
      italic: ed.isActive("italic"),
      strike: ed.isActive("strike"),
      code: ed.isActive("code"),
      link: ed.isActive("link"),
      h2: ed.isActive("heading", { level: 2 }),
      h3: ed.isActive("heading", { level: 3 }),
    }),
  });
  const chain = () => editor.chain().focus();
  return (
    <>
      <Button label="Heading 2" pressed={s.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()}>
        H2
      </Button>
      <Button label="Heading 3" pressed={s.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()}>
        H3
      </Button>
      <Divider />
      <Button label="Bold" pressed={s.bold} onClick={() => chain().toggleBold().run()}>
        <b>B</b>
      </Button>
      <Button label="Italic" pressed={s.italic} onClick={() => chain().toggleItalic().run()}>
        <em>I</em>
      </Button>
      <Button label="Strikethrough" pressed={s.strike} onClick={() => chain().toggleStrike().run()}>
        <s>S</s>
      </Button>
      <Button label="Inline code" pressed={s.code} onClick={() => chain().toggleCode().run()}>
        <span className="pe-mono">&lt;/&gt;</span>
      </Button>
      <Divider />
      <Button label={s.link ? "Edit link" : "Add link"} pressed={s.link} onClick={onLink}>
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M6.7 9.3a3 3 0 0 0 4.2 0l2.1-2.1a3 3 0 0 0-4.2-4.2l-.6.6" />
          <path d="M9.3 6.7a3 3 0 0 0-4.2 0L3 8.8A3 3 0 0 0 7.2 13l.6-.6" />
        </svg>
      </Button>
      {s.link && (
        <Button label="Remove link" onClick={() => chain().extendMarkRange("link").unsetLink().run()}>
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <path d="M6.7 9.3a3 3 0 0 0 4.2 0l2.1-2.1a3 3 0 0 0-4.2-4.2l-.6.6" />
            <path d="M9.3 6.7a3 3 0 0 0-4.2 0L3 8.8A3 3 0 0 0 7.2 13l.6-.6" />
            <path d="M2 2l12 12" />
          </svg>
        </Button>
      )}
    </>
  );
}

function LinkForm({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const [value, setValue] = useState(() => (editor.getAttributes("link").href as string | undefined) ?? "");
  const [invalid, setInvalid] = useState(false);
  const errorId = useId();
  const hasLink = editor.isActive("link");
  useRepositionOn(editor, textKey, invalid); // the error row changes the toolbar's height

  const leave = () => {
    onDone();
    editor.commands.focus();
  };
  const apply = () => {
    if (!value.trim()) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      onDone();
      return;
    }
    const href = normalizeHref(value);
    if (!href) {
      setInvalid(true);
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    onDone();
  };

  return (
    <form
      className="pe-link-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <input
        autoFocus
        type="text"
        inputMode="url"
        autoComplete="off"
        spellCheck={false}
        aria-label="Link URL"
        placeholder="https://…"
        value={value}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined}
        onChange={(e) => {
          setValue(e.target.value);
          setInvalid(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            leave();
          }
        }}
      />
      <button type="submit" className="pe-tb pe-tb-text" aria-label="Apply link">
        Apply
      </button>
      {hasLink && (
        <button
          type="button"
          className="pe-tb pe-tb-text"
          aria-label="Remove link"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            editor.chain().focus().extendMarkRange("link").unsetLink().run();
            onDone();
          }}
        >
          Remove
        </button>
      )}
      {invalid && (
        <span id={errorId} role="alert" className="pe-tb-error">
          Use an http(s), mailto, /path or #anchor link
        </span>
      )}
    </form>
  );
}

/* ---------- table ---------- */

function tableDom(editor: Editor): HTMLElement | null {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name === "table") {
      const dom = editor.view.nodeDOM($from.before(d));
      return dom instanceof HTMLElement ? dom : null;
    }
  }
  return null;
}

export function TableBubble({ editor }: { editor: Editor }) {
  const options = useMemo(() => ({ placement: "top-start" as const, offset: 8, flip: true, shift: { padding: 8 } }), []);
  return (
    <BubbleMenu
      editor={editor}
      pluginKey={tableKey}
      className="pe-toolbar"
      role="toolbar"
      aria-label="Table"
      updateDelay={0}
      options={options}
      getReferencedVirtualElement={() => {
        const el = tableDom(editor);
        return el ? { getBoundingClientRect: () => el.getBoundingClientRect(), contextElement: el } : null;
      }}
      shouldShow={({ editor: ed, state }) =>
        ed.isEditable && ed.isActive("table") && (state.selection.empty || state.selection instanceof CellSelection)
      }
    >
      <TableButtons editor={editor} />
    </BubbleMenu>
  );
}

function TableButtons({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({
      addRow: ed.can().addRowAfter(),
      delRow: ed.can().deleteRow(),
      addCol: ed.can().addColumnAfter(),
      delCol: ed.can().deleteColumn(),
      header: ed.can().toggleHeaderRow(),
    }),
  });
  const chain = () => editor.chain().focus();
  return (
    <>
      <Button className="pe-tb-text" label="Add row below" disabled={!s.addRow} onClick={() => chain().addRowAfter().run()}>
        + Row
      </Button>
      <Button className="pe-tb-text" label="Delete row" disabled={!s.delRow} onClick={() => chain().deleteRow().run()}>
        − Row
      </Button>
      <Divider />
      <Button className="pe-tb-text" label="Add column to the right" disabled={!s.addCol} onClick={() => chain().addColumnAfter().run()}>
        + Col
      </Button>
      <Button className="pe-tb-text" label="Delete column" disabled={!s.delCol} onClick={() => chain().deleteColumn().run()}>
        − Col
      </Button>
      <Divider />
      <Button className="pe-tb-text" label="Toggle header row" disabled={!s.header} onClick={() => chain().toggleHeaderRow().run()}>
        Header
      </Button>
      <Divider />
      <Button className="pe-tb-text pe-tb-danger" label="Delete table" onClick={() => chain().deleteTable().run()}>
        Delete table
      </Button>
    </>
  );
}

/* ---------- image ---------- */

export function ImageBubble({ editor }: { editor: Editor }) {
  const options = useMemo(() => ({ placement: "top" as const, offset: 8, flip: true, shift: { padding: 8 } }), []);
  const image = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      const sel = ed.state.selection;
      if (!(sel instanceof NodeSelection) || sel.node.type.name !== "image") return null;
      return { pos: sel.from, alt: String(sel.node.attrs.alt ?? ""), title: String(sel.node.attrs.title ?? "") };
    },
  });
  // The fields mount after the selection changes; re-measure once they are in the DOM.
  useRepositionOn(editor, imageKey, image?.pos);
  return (
    <BubbleMenu
      editor={editor}
      pluginKey={imageKey}
      className="pe-toolbar"
      role="toolbar"
      aria-label="Image"
      updateDelay={0}
      options={options}
      shouldShow={({ editor: ed, state }) =>
        ed.isEditable && state.selection instanceof NodeSelection && state.selection.node.type.name === "image"
      }
    >
      {image && <ImageFields key={`${image.pos}`} editor={editor} {...image} />}
    </BubbleMenu>
  );
}

function ImageFields({ editor, pos, alt: initialAlt, title: initialTitle }: { editor: Editor; pos: number; alt: string; title: string }) {
  const [alt, setAlt] = useState(initialAlt);
  const [title, setTitle] = useState(initialTitle);

  const commit = (next: { alt: string; title: string }) => {
    const node = editor.state.doc.nodeAt(pos);
    if (!node || node.type.name !== "image") return;
    if (node.attrs.alt === next.alt && (node.attrs.title ?? "") === next.title) return;
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, alt: next.alt, title: next.title || null }));
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === "Escape") {
      e.preventDefault();
      commit({ alt, title });
      editor.commands.focus();
    }
  };

  return (
    <div className="pe-link-form">
      <input
        type="text"
        aria-label="Alt text"
        placeholder="Alt text"
        value={alt}
        onChange={(e) => setAlt(e.target.value)}
        onBlur={() => commit({ alt, title })}
        onKeyDown={keys}
      />
      <input
        type="text"
        aria-label="Caption"
        placeholder="Caption (optional)"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => commit({ alt, title })}
        onKeyDown={keys}
      />
      <button
        type="button"
        className="pe-tb pe-tb-text pe-tb-danger"
        aria-label="Remove image"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editor.chain().focus().deleteSelection().run()}
      >
        Remove
      </button>
    </div>
  );
}
