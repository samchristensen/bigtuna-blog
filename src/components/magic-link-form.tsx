"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

type Phase = "idle" | "sending" | "sent" | "limited" | "failed";

/**
 * Requests a sign-in link. The reply is identical whether or not the address is on a list, so the
 * form cannot be used to find out who has been invited anywhere.
 */
export function MagicLinkForm({ callbackURL }: { callbackURL: string }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [sentTo, setSentTo] = useState("");

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email")).trim();
    setPhase("sending");
    const { error } = await authClient.signIn.magicLink({ email, callbackURL });
    if (error?.status === 429) return setPhase("limited");
    if (error && error.status !== 400) return setPhase("failed");
    setSentTo(email);
    setPhase("sent");
  }

  if (phase === "sent") {
    return (
      <div role="status" className="mt-6 rounded-xl border border-border bg-surface px-4 py-4 text-left text-[15px]">
        <p className="font-medium">Check your email</p>
        <p className="mt-1 text-muted">
          If <span className="text-fg">{sentTo}</span> is on the list, a sign-in link is on its way. It expires in 15 minutes.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mx-auto mt-6 grid max-w-sm gap-2.5 text-left">
      <input
        name="email"
        type="email"
        required
        autoComplete="email"
        placeholder="you@example.com"
        aria-label="Email"
        className="w-full rounded-lg border border-border bg-bg px-3.5 py-2.5 text-[15px] focus-visible:outline-2 focus-visible:outline-offset-1"
      />
      {phase === "limited" && <p role="alert" className="text-sm text-accent">Too many requests. Wait a minute and try again.</p>}
      {phase === "failed" && <p role="alert" className="text-sm text-accent">Couldn&apos;t send the link. Try again in a moment.</p>}
      <button
        type="submit"
        disabled={phase === "sending"}
        className="cursor-pointer rounded-lg border border-fg bg-fg px-3.5 py-2.5 text-sm font-medium text-bg disabled:opacity-60"
      >
        {phase === "sending" ? "Sending…" : "Email me a link"}
      </button>
    </form>
  );
}
