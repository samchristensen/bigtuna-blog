"use client";

import { useEffect, useRef, useState } from "react";

export const iconButton =
  "inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-fg disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent";

export function MicIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <rect x="5.5" y="1.75" width="5" height="8" rx="2.5" />
      <path d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2" />
    </svg>
  );
}

function DictateIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M2.5 4h11M2.5 8h11M2.5 12h6" />
    </svg>
  );
}

function TalkIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
      <path d="M2.5 6.5v3M5.25 4v8M8 2.5v11M10.75 4v8M13.5 6.5v3" />
    </svg>
  );
}

/**
 * The microphone button beside the message box. Opens a menu with the two ways to speak: Dictate (words
 * go into the box) and Talk (a spoken conversation). While dictating, it is the button that ends it.
 */
export function VoiceMenu({
  dictating,
  disabled,
  talkDisabled,
  onDictate,
  onTalk,
  onStop,
}: {
  dictating: boolean;
  disabled: boolean;
  /** Talk sends at once, so it waits for a reply in progress. */
  talkDisabled: boolean;
  onDictate: () => void;
  onTalk: () => void;
  onStop: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (!open) return;
    items.current.find((el) => el && !el.disabled)?.focus();
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function close() {
    setOpen(false);
    button.current?.focus();
  }

  function onMenuKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      return close();
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const enabled = items.current.filter((el): el is HTMLButtonElement => !!el && !el.disabled);
    const at = enabled.indexOf(document.activeElement as HTMLButtonElement);
    enabled[(at + (e.key === "ArrowDown" ? 1 : -1) + enabled.length) % enabled.length]?.focus();
  }

  if (dictating) {
    return (
      <button type="button" onClick={onStop} className={`${iconButton} bg-accent-soft text-accent hover:bg-accent-soft hover:text-accent`} aria-label="Stop dictating" title="Stop dictating">
        <span className="animate-pulse">
          <MicIcon />
        </span>
      </button>
    );
  }

  const option = "flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-surface focus-visible:bg-surface focus-visible:outline-none disabled:cursor-default disabled:opacity-50";
  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Speak"
        title="Speak: dictate or talk"
        onClick={() => setOpen((v) => !v)}
        className={`${iconButton} aria-expanded:bg-surface aria-expanded:text-fg`}
      >
        <MicIcon />
      </button>
      {open && (
        <div role="menu" aria-label="Speak" onKeyDown={onMenuKey} className="absolute bottom-full left-0 z-10 mb-2 w-64 rounded-xl border border-border bg-bg p-1 shadow-lg">
          <button
            ref={(el) => {
              items.current[0] = el;
            }}
            type="button"
            role="menuitem"
            className={option}
            onClick={() => {
              setOpen(false);
              onDictate();
            }}
          >
            <span className="mt-0.5 text-muted">
              <DictateIcon />
            </span>
            <span>
              <span className="block text-sm font-medium">Dictate</span>
              <span className="block text-xs text-muted">Type what you say into the box, then send it yourself.</span>
            </span>
          </button>
          <button
            ref={(el) => {
              items.current[1] = el;
            }}
            type="button"
            role="menuitem"
            disabled={talkDisabled}
            className={option}
            onClick={() => {
              setOpen(false);
              onTalk();
            }}
          >
            <span className="mt-0.5 text-muted">
              <TalkIcon />
            </span>
            <span>
              <span className="block text-sm font-medium">Talk</span>
              <span className="block text-xs text-muted">A spoken back-and-forth: it listens, answers aloud, and listens again.</span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}

