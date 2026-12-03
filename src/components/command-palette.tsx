"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { email } from "@/content/site";
import { isTyping } from "./is-typing";
import { Kbd } from "./kbd";
import { useToggleTheme } from "./theme-toggle";

type Command = {
  id: string;
  label: string;
  /** Extra words that find the command but are not shown. */
  keywords: string;
  /** Right-aligned detail: where it goes, or what kind of thing it is. */
  detail: string;
  run: () => void;
};

const OPEN_EVENT = "command-palette:open";

/** Opens the palette from anywhere in the page (the home page hint is a button). */
export function openCommandPalette() {
  dispatchEvent(new Event(OPEN_EVENT));
}

/** Lower is better; -1 means no match. Prefix of the label beats prefix of a word beats a plain substring. */
function rank(c: Command, q: string) {
  const label = c.label.toLowerCase();
  if (label.startsWith(q)) return 0;
  if (label.split(/\s+/).some((w) => w.startsWith(q))) return 1;
  const keywords = c.keywords.toLowerCase();
  if (keywords.split(/\s+/).some((w) => w.startsWith(q))) return 2;
  return label.includes(q) || keywords.includes(q) ? 3 : -1;
}

function filterCommands(commands: Command[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return commands;
  return commands
    .map((c, i) => ({ c, i, r: rank(c, q) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.c);
}

/**
 * The site's command menu: `/` or ⌘K / Ctrl K opens it, typing filters it, ↑ ↓ and Enter pick.
 * It replaces the old single-key shortcuts, so ordinary typing never navigates.
 */
export function CommandPalette() {
  const router = useRouter();
  const { toggle: toggleTheme } = useToggleTheme();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const go = useCallback(
    (href: string) => () => {
      if (location.pathname !== href) router.push(href);
    },
    [router],
  );

  const commands = useMemo<Command[]>(
    () => [
      { id: "home", label: "Home", keywords: "start index", detail: "Page", run: go("/") },
      { id: "writing", label: "Writing", keywords: "posts blog essays notes projects", detail: "Page", run: go("/writing") },
      { id: "about", label: "About", keywords: "me sam bio", detail: "Page", run: go("/about") },
      { id: "theme", label: "Toggle theme", keywords: "dark light mode appearance", detail: "Action", run: toggleTheme },
      { id: "rss", label: "RSS feed", keywords: "subscribe atom xml", detail: "Action", run: () => open("/feed.xml", "_blank", "noopener") },
      { id: "email", label: "Email me", keywords: "contact hi mail", detail: email, run: () => location.assign(`mailto:${email}`) },
    ],
    [go, toggleTheme],
  );
  const results = useMemo(() => filterCommands(commands, query), [commands, query]);
  const current = results[Math.min(active, results.length - 1)];

  useEffect(() => {
    const open = () => {
      const d = dialog.current;
      if (d && !d.open) d.showModal();
    };
    const onKey = (e: KeyboardEvent) => {
      const d = dialog.current;
      if (!d) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (d.open) d.close();
        else open();
        return;
      }
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      if (isTyping(e.target) || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      open();
    };
    addEventListener("keydown", onKey);
    addEventListener(OPEN_EVENT, open);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener(OPEN_EVENT, open);
    };
  }, []);

  useEffect(() => {
    document.getElementById(`palette-${current?.id}`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  function run(c: Command | undefined) {
    if (!c) return;
    dialog.current?.close();
    c.run();
  }

  function onInputKey(e: React.KeyboardEvent) {
    const n = results.length;
    if (!n || e.nativeEvent.isComposing) return;
    const ctrl = e.ctrlKey && !e.metaKey && !e.altKey;
    if (e.key === "ArrowDown" || (ctrl && (e.key === "n" || e.key === "j"))) {
      e.preventDefault();
      setActive((i) => (Math.min(i, n - 1) + 1) % n);
    } else if (e.key === "ArrowUp" || (ctrl && (e.key === "p" || e.key === "k"))) {
      e.preventDefault();
      setActive((i) => (Math.min(i, n - 1) + n - 1) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      run(current);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-label="Command menu"
      onClose={() => {
        setQuery("");
        setActive(0);
      }}
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current.close();
      }}
      className="mx-auto mb-auto mt-[14vh] w-[min(520px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-bg p-0 text-fg shadow-2xl outline-none backdrop:bg-bg/70 backdrop:backdrop-blur-sm"
    >
      <input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onInputKey}
        role="combobox"
        aria-expanded
        aria-controls="palette-list"
        aria-activedescendant={current ? `palette-${current.id}` : undefined}
        aria-autocomplete="list"
        aria-label="Search commands"
        placeholder="Go to, or do something…"
        autoComplete="off"
        spellCheck={false}
        className="w-full border-b border-border bg-transparent px-4 py-3.5 text-[15px] outline-none placeholder:text-muted"
      />
      <ul id="palette-list" role="listbox" aria-label="Commands" className="max-h-[min(50vh,22rem)] overflow-y-auto p-1.5">
        {results.map((c) => (
          <li
            key={c.id}
            id={`palette-${c.id}`}
            role="option"
            aria-selected={c === current}
            onMouseMove={() => setActive(results.indexOf(c))}
            onClick={() => run(c)}
            className="flex cursor-pointer items-center justify-between gap-4 rounded-lg px-3 py-2 text-[15px] aria-selected:bg-surface aria-selected:text-accent"
          >
            <span>{c.label}</span>
            <span className="font-mono text-xs text-muted">{c.detail}</span>
          </li>
        ))}
        {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">Nothing matches.</li>}
      </ul>
      <p className="flex items-center gap-3 border-t border-border px-4 py-2 text-xs text-muted max-sm:hidden pointer-coarse:hidden">
        <span>
          <Kbd>↑</Kbd> <Kbd>↓</Kbd> move
        </span>
        <span>
          <Kbd>↵</Kbd> select
        </span>
        <span>
          <Kbd>esc</Kbd> close
        </span>
      </p>
    </dialog>
  );
}

/** Header pointer to the menu. Hidden where there is no keyboard. */
export function CommandButton() {
  return (
    <button
      type="button"
      onClick={openCommandPalette}
      aria-label="Open command menu"
      title="Command menu (/ or ⌘K)"
      className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2 text-sm text-muted transition-colors hover:text-fg max-sm:hidden pointer-coarse:hidden"
    >
      Jump to <Kbd>/</Kbd>
    </button>
  );
}
