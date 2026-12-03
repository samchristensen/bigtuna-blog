"use client";

import { useState } from "react";
import { primaryButton } from "@/components/ui-classes";
import { callAction } from "@/lib/action-result";
import { answerConsentAction } from "./actions";

const secondary = "cursor-pointer rounded-lg border border-border bg-bg px-3.5 py-2 text-sm font-medium hover:border-fg disabled:opacity-60";

/** Allow or deny; on success the browser goes back to the assistant. `oauthQuery` is the page's signed request. */
export function ConsentButtons({ scope, oauthQuery }: { scope: string; oauthQuery: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function answer(accept: boolean) {
    setPending(true);
    setError(null);
    const res = await callAction(answerConsentAction({ accept, scope, oauthQuery }));
    if (res.ok) return window.location.assign(res.url);
    setPending(false);
    setError(res.error);
  }

  return (
    <div className="grid gap-2">
      <div className="flex gap-2.5">
        <button type="button" disabled={pending} onClick={() => answer(true)} className={primaryButton}>
          Allow
        </button>
        <button type="button" disabled={pending} onClick={() => answer(false)} className={secondary}>
          Deny
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-accent">
          {error}
        </p>
      )}
    </div>
  );
}
