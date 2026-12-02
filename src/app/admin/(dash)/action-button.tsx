"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { callAction, type ActionResult } from "@/lib/action-result";

/**
 * A quiet text button that runs a server action (after `confirmText`, when given), shows a failure
 * inline, and refreshes the page's data on success.
 */
export function ActionButton({
  action,
  label,
  ariaLabel,
  confirmText,
}: {
  action: () => Promise<ActionResult>;
  label: string;
  ariaLabel: string;
  confirmText?: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (confirmText && !confirm(confirmText)) return;
    setPending(true);
    setError(null);
    try {
      const res = await callAction(action());
      if (!res.ok) return setError(res.error);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="inline-flex items-center gap-2">
      {error && (
        <span role="alert" className="text-accent">
          {error}
        </span>
      )}
      <button
        type="button"
        disabled={pending}
        aria-label={ariaLabel}
        onClick={run}
        className="cursor-pointer underline decoration-border underline-offset-4 hover:text-fg disabled:opacity-60"
      >
        {label}
      </button>
    </span>
  );
}
