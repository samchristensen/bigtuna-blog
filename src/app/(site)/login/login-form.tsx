"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { inputClass, primaryButton } from "@/components/ui-classes";
import { authClient } from "@/lib/auth-client";

const field = `${inputClass} w-full`;

/** The owner's password sign-in; lands on `next` (the admin, or an agent's sign-in to resume). */
export function PasswordForm({ next }: { next: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    const { error } = await authClient.signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
    });
    if (error) {
      setError(error.status === 429 ? "Too many attempts. Wait a few seconds and try again." : "That email and password didn't match.");
      setPending(false);
      return;
    }
    // The OAuth authorize endpoint is a server route, not a page: leave the app for it.
    if (next.startsWith("/api/")) return window.location.assign(next);
    router.push(next);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 grid gap-2.5 text-left">
      <input name="email" type="email" required autoComplete="username" placeholder="you@example.com" aria-label="Email" className={field} />
      <input name="password" type="password" required autoComplete="current-password" placeholder="Password" aria-label="Password" className={field} />
      {error && (
        <p role="alert" className="text-sm text-accent">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className={primaryButton}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
