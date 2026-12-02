"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Kbd } from "./kbd";
import {
  getShortcutSections,
  isTyping,
  registerShortcutSection,
  subscribeShortcutSections,
  type ShortcutSection,
} from "./shortcuts-store";
import { useToggleTheme } from "./theme-toggle";

/** Single-key navigation. Keep in sync with the tiles on the home page (data-shortcut). */
const routes: Record<string, string> = {
  h: "/",
  w: "/writing",
  p: "/writing#projects",
  a: "/about",
};

const globalSections: ShortcutSection[] = [
  {
    title: "Go to",
    items: [
      { label: "Home", keys: ["H"] },
      { label: "Writing", keys: ["W"] },
      { label: "Projects", keys: ["P"] },
      { label: "About", keys: ["A"] },
    ],
  },
  {
    title: "Anywhere",
    items: [
      { label: "Toggle theme", keys: ["T"] },
      { label: "Shortcuts", keys: ["?"] },
      { label: "Close", keys: ["Esc"] },
    ],
  },
];

/** Registers a page-specific block in the `?` overlay while mounted. */
export function ShortcutSectionRegistration({ section }: { section: ShortcutSection }) {
  useEffect(() => registerShortcutSection(section), [section]);
  return null;
}

export function Shortcuts() {
  const router = useRouter();
  const { toggle: toggleTheme } = useToggleTheme();
  const dialog = useRef<HTMLDialogElement>(null);
  const extra = useSyncExternalStore(subscribeShortcutSections, getShortcutSections, getShortcutSections);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const d = dialog.current;
      if (!d || d.open || isTyping(e.target)) return;

      if (e.key === "?") {
        d.showModal();
        return;
      }
      const key = e.key.toLowerCase();
      if (key === "t") {
        toggleTheme();
        return;
      }
      const href = routes[key];
      if (!href) return;
      e.preventDefault();
      const url = new URL(href, location.href);
      if (url.pathname === location.pathname) {
        // Same page, only the hash differs (P or W on /writing). router.push changes the URL with
        // pushState, which fires no `hashchange`, so the writing filter would not follow it.
        if (url.href === location.href) return;
        const oldURL = location.href;
        history.pushState(null, "", url);
        dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL: url.href }));
        return;
      }
      // Flash the page's matching tile before navigating. Pages visited earlier stay in the DOM, hidden,
      // so only a visible tile counts, and the flag is cleared because this page may be shown again.
      const tile = [...document.querySelectorAll<HTMLElement>(`[data-shortcut="${key}"]`)].find((t) => t.checkVisibility());
      if (!tile) return router.push(href);
      tile.setAttribute("data-pressed", "");
      setTimeout(() => {
        router.push(href);
        tile.removeAttribute("data-pressed");
      }, 160);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [router, toggleTheme]);

  const sections = [...extra, ...globalSections];

  return (
    <dialog
      ref={dialog}
      aria-label="Keyboard shortcuts"
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current.close();
      }}
      className="m-auto w-[min(440px,calc(100vw-2rem))] outline-none rounded-2xl border border-border bg-bg p-5 text-fg shadow-2xl backdrop:bg-bg/70 backdrop:backdrop-blur-sm"
    >
      <h2 className="mb-3 text-[15px] font-semibold">Keyboard shortcuts</h2>
      {sections.map((s) => (
        <section key={s.title} className="mt-4 first-of-type:mt-0">
          <h3 className="mb-1.5 font-mono text-[11px] font-medium uppercase tracking-wider text-muted">{s.title}</h3>
          <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            {s.items.map((i) => (
              <li key={i.label} className="flex items-center justify-between gap-3">
                <span>{i.label}</span>
                <span className="flex gap-1">
                  {i.keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </dialog>
  );
}
