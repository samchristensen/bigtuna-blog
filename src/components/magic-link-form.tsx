"use client";

import { useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { inputClass, primaryButton } from "./ui-classes";

type Phase = "idle" | "sending" | "sent" | "limited" | "failed";

/**
 * Requests a sign-in link. Any address may ask; the reply is identical whether or not a link is
 * actually sent (unknown, banned or rate-limited addresses get nothing), so the form reveals nothing.
 */
export function MagicLinkForm({ callbackURL, autoFocus = false }: { callbackURL: string; autoFocus?: boolean }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [sentTo, setSentTo] = useState("");
  const sentPanel = useRef<HTMLDivElement>(null);

  // The form the keyboard focus was in is gone once the link is sent; move focus to its replacement.
  useEffect(() => {
    if (phase === "sent") sentPanel.current?.focus();
  }, [phase]);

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
      <div
        ref={sentPanel}
        role="status"
        tabIndex={-1}
        className="mt-6 rounded-xl border border-border bg-surface px-4 py-4 text-left text-[15px] outline-none"
      >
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
        autoFocus={autoFocus}
        autoComplete="email"
        placeholder="you@example.com"
        aria-label="Email"
        className={`${inputClass} w-full`}
      />
      <input name="website" type="text" tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] size-px opacity-0" />
      {phase === "limited" && <p role="alert" className="text-sm text-accent">Too many requests. Wait a minute and try again.</p>}
      {phase === "failed" && <p role="alert" className="text-sm text-accent">Couldn&apos;t send the link. Try again in a moment.</p>}
      <button type="submit" disabled={phase === "sending"} className={primaryButton}>
        {phase === "sending" ? "Sending…" : "Email me a link"}
      </button>
    </form>
  );
}
