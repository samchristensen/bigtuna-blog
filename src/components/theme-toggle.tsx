"use client";

import { useTheme } from "next-themes";
import { useCallback } from "react";

/** The one light/dark switch: the header button, the account menu and the `T` shortcut all use it. */
export function useToggleTheme() {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const toggle = useCallback(() => setTheme(dark ? "light" : "dark"), [dark, setTheme]);
  return { dark, toggle };
}

export function ThemeToggle() {
  const { toggle } = useToggleTheme();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Toggle theme"
      title="Toggle theme (T)"
      className="grid size-8 cursor-pointer place-items-center rounded-lg border border-border text-sm text-muted transition-colors hover:text-fg"
    >
      ◐
    </button>
  );
}
