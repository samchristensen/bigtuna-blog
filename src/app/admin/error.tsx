"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;

  return (
    <div className="mx-auto w-full max-w-3xl px-6">
      <header className="flex items-center py-6">
        <Link href="/admin" className="flex items-center gap-2 font-semibold tracking-tight no-underline">
          <i className="inline-block size-[18px] rounded-[50%_50%_50%_4px] bg-accent" aria-hidden />
          bigtuna.dev
          <span className="font-normal text-muted">/ admin</span>
        </Link>
      </header>
      <div role="alert" className="pt-16">
        <h1 className="text-[26px] font-semibold tracking-tight">Something went wrong</h1>
        <p className="mt-2 text-muted">
          This page hit an error.
          {digest && (
            <>
              {" "}
              Server log reference: <code className="font-mono text-fg">{digest}</code>
            </>
          )}
        </p>
        <div className="mt-6 flex gap-3">
          <button
            type="button"
            onClick={retry}
            className="cursor-pointer rounded-lg border border-fg bg-fg px-3.5 py-2 text-sm font-medium text-bg"
          >
            Try again
          </button>
          <Link href="/admin" className="rounded-lg border border-border px-3.5 py-2 text-sm font-medium no-underline hover:border-muted">
            Back to the dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
