"use client";

import { Fragment, useEffect, useId, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/core";
import { parseEmbedUrl } from "@/lib/editor/schema";
import { insertBlock } from "./commands";
import { floatingStyle } from "./position";
import { exitSuggestion } from "@tiptap/suggestion";
import { slashKey, type SlashController, type SlashState } from "./slash";

/** Re-renders on scroll/resize so fixed-position popups follow their anchor. */
function useReposition() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    window.addEventListener("scroll", bump, true);
    window.addEventListener("resize", bump);
    return () => {
      window.removeEventListener("scroll", bump, true);
      window.removeEventListener("resize", bump);
    };
  }, []);
  return bump;
}

/** The `/` command palette and the inline embed URL prompt, both rendered in a body portal. */
export function SlashMenu({ controller, editor }: { controller: SlashController; editor: Editor }) {
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getServerSnapshot);
  return (
    <>
      {snap.slash && <Palette controller={controller} editor={editor} state={snap.slash} />}
      {snap.embedPrompt && <EmbedPrompt controller={controller} editor={editor} anchor={snap.embedPrompt.anchor} />}
    </>
  );
}

function Palette({
  controller,
  editor,
  state,
}: {
  controller: SlashController;
  editor: Editor;
  state: SlashState;
}) {
  const uid = useId();
  const listId = `${uid}-slash`;
  const optionId = (i: number) => `${uid}-slash-${i}`;
  const listRef = useRef<HTMLDivElement>(null);
  const { items, index, query } = state;
  useReposition();

  // Expose the active option on the editable element so screen readers announce the selection.
  useEffect(() => {
    const dom = editor.view.dom;
    dom.setAttribute("aria-controls", listId);
    return () => {
      dom.removeAttribute("aria-controls");
      dom.removeAttribute("aria-activedescendant");
    };
  }, [editor, listId]);
  // Clicking away from the editor closes the menu (clicks inside it are mousedown-prevented, so never blur).
  useEffect(() => {
    const onBlur = () => exitSuggestion(editor.view, slashKey);
    editor.on("blur", onBlur);
    return () => void editor.off("blur", onBlur);
  }, [editor]);
  useEffect(() => {
    const dom = editor.view.dom;
    const activeId = `${uid}-slash-${index}`;
    if (items.length) dom.setAttribute("aria-activedescendant", activeId);
    else dom.removeAttribute("aria-activedescendant");
    listRef.current?.querySelector<HTMLElement>(`[id="${activeId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [editor, items, index, uid]);

  const style = floatingStyle(state.anchor, 290, 360);
  // A slash in ordinary prose ("and / or") should not leave an empty menu hanging around.
  if (!style || (items.length === 0 && /\s/.test(query.trim()))) return null;

  const searching = query.trim() !== "";
  return createPortal(
    <div
      ref={listRef}
      id={listId}
      role="listbox"
      aria-label="Insert block"
      className="pe-slash"
      style={style}
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.length === 0 && <div className="pe-slash-empty">No matching blocks</div>}
      {searching && items.length > 0 && <h6 aria-hidden="true">Results for “{query.trim()}”</h6>}
      {items.map((item, i) => {
        const header = !searching && item.group !== items[i - 1]?.group ? item.group : null;
        return (
          <Fragment key={item.id}>
            {header && <h6 aria-hidden="true">{header}</h6>}
            <div
              id={optionId(i)}
              role="option"
              aria-selected={i === index}
              className={i === index ? "on" : undefined}
              onMouseMove={() => controller.setIndex(i)}
              onClick={() => state.select(item)}
            >
              <u aria-hidden="true">{item.icon}</u>
              <span>
                {item.title}
                <small>{item.hint}</small>
              </span>
            </div>
          </Fragment>
        );
      })}
    </div>,
    document.body,
  );
}

function EmbedPrompt({
  controller,
  editor,
  anchor,
}: {
  controller: SlashController;
  editor: Editor;
  anchor: () => { left: number; top: number; bottom: number } | null;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  useReposition();

  const close = (refocus: boolean) => {
    controller.closeEmbedPrompt();
    if (refocus) editor.commands.focus();
  };
  const submit = () => {
    const embed = parseEmbedUrl(value);
    if (!embed) {
      setError("Enter a full http(s) URL, e.g. https://youtu.be/…");
      return;
    }
    controller.closeEmbedPrompt();
    insertBlock(editor, { type: "embed", attrs: embed });
  };

  const style = floatingStyle(anchor, 360, 140);
  if (!style) return null;
  return createPortal(
    <form
      className="pe-url-prompt"
      noValidate
      style={style}
      aria-label="Embed a link"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close(false);
      }}
    >
      <label className="pe-url-prompt-label" htmlFor={`${errorId}-in`}>
        Embed a YouTube video or any link
      </label>
      <div className="pe-url-prompt-row">
        <input
          id={`${errorId}-in`}
          autoFocus
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="Paste a URL and press Enter"
          value={value}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              close(true);
            }
          }}
        />
        <button type="submit" className="pe-url-prompt-go">
          Embed
        </button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="pe-url-prompt-error">
          {error}
        </p>
      )}
    </form>,
    document.body,
  );
}
