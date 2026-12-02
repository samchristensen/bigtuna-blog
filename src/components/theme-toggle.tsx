"use client";

import { useTheme } from "next-themes";

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      aria-label="Toggle theme"
      title="Toggle theme (T)"
      className="grid size-8 cursor-pointer place-items-center rounded-lg border border-border text-sm text-muted transition-colors hover:text-fg"
    >
      ◐
    </button>
  );
}
