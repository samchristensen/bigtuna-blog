"use client";

import Link from "next/link";
import { useEffect } from "react";

/** Rendered inside the (site) layout, so the header, footer and shortcuts stay usable. */
export default function SiteError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="pt-24 text-center">
      <p className="font-mono text-sm text-accent">500</p>
      <h1 className="mt-2 text-[30px] font-semibold tracking-tight">Something went wrong.</h1>
      <p className="mt-3 text-muted">This page didn&apos;t load. It&apos;s probably temporary.</p>
      <div className="mt-6 flex justify-center gap-3">
        <button
          type="button"
          onClick={retry}
          className="cursor-pointer rounded-lg border border-fg bg-fg px-3.5 py-2 text-sm font-medium text-bg"
        >
          Try again
        </button>
        <Link href="/" className="rounded-lg border border-border px-3.5 py-2 text-sm font-medium no-underline hover:border-muted">
          Go home
        </Link>
      </div>
    </div>
  );
}
