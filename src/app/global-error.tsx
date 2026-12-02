"use client";

import { useEffect } from "react";
import "./globals.css";

/**
 * Replaces the root layout when it fails, so it brings its own <html> and styles. No fonts or
 * ThemeProvider here: the tokens follow the OS color scheme.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-dvh">
        <title>Something went wrong · bigtuna.dev</title>
        <main role="alert" className="mx-auto max-w-2xl px-6 pt-24 text-center">
          <p className="font-mono text-sm text-accent">500</p>
          <h1 className="mt-2 text-[30px] font-semibold tracking-tight">Something went wrong.</h1>
          <p className="mt-3 text-muted">The site hit an error. It&apos;s probably temporary.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-6 cursor-pointer rounded-lg border border-fg bg-fg px-3.5 py-2 text-sm font-medium text-bg"
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
