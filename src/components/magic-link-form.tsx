"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

type Phase = "idle" | "sending" | "sent" | "limited" | "failed";

/**
 * Requests a sign-in link. Any address may ask; the reply is identical whether or not a link is
 * actually sent (unknown, banned or rate-limited addresses get nothing), so the form reveals nothing.
 */
export function MagicLinkForm({ callbackURL }: { callbackURL: string }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [sentTo, setSentTo] = useState("");

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email")).trim();
    setSentTo(email);
    // Honeypot: people never see this field, form-filling bots do. Pretend it worked.
    if (String(form.get("website") ?? "")) return setPhase("sent");
    setPhase("sending");
    const { error } = await authClient.signIn.magicLink({ email, callbackURL });
    if (error?.status === 429) return setPhase("limited");
    if (error && error.status !== 400) return setPhase("failed");
    setPhase("sent");
  }

  if (phase === "sent") {
    return (
      <div role="status" className="mt-6 rounded-xl border border-border bg-surface px-4 py-4 text-left text-[15px]">
        <p className="font-medium">Check your email</p>
        <p className="mt-1 text-muted">
          If <span className="text-fg">{sentTo}</span> can sign in here, a link is on its way. It works once and expires in 15 minutes.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="relative mx-auto mt-6 grid max-w-sm gap-2.5 text-left">
      <input
        name="email"
        type="email"
        required
        autoComplete="email"
        placeholder="you@example.com"
        aria-label="Email"
        className="w-full rounded-lg border border-border bg-bg px-3.5 py-2.5 text-[15px] focus-visible:outline-2 focus-visible:outline-offset-1"
      />
      <input name="website" type="text" tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] size-px opacity-0" />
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
