"use client";

import { Mark } from "@/components/mark";
import Link from "next/link";
import { useEffect } from "react";
import { primaryButton, secondaryButton } from "./classes";

export default function AdminError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error && typeof error.digest === "string" ? error.digest : null;

  return (
    <div className="mx-auto w-full max-w-3xl px-6">
      <header className="flex items-center py-6">
        <Link href="/admin" className="flex items-center gap-2 font-semibold tracking-tight no-underline">
          <Mark size={18} variant="glyph" className="text-accent" />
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
          <button type="button" onClick={retry} className={primaryButton}>
            Try again
          </button>
          <Link href="/admin" className={secondaryButton}>
            Back to the dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
