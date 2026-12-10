"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

const button =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-border bg-bg px-3.5 py-2 text-sm font-medium transition-colors hover:border-fg disabled:opacity-60";

const providers = [
  {
    id: "google",
    label: "Google",
    icon: (
      <svg viewBox="0 0 48 48" className="size-4" aria-hidden>
        <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
        <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2A11.9 11.9 0 0 1 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3a12 12 0 0 1-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
      </svg>
    ),
  },
  {
    id: "github",
    label: "GitHub",
    icon: (
      <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>
        <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
      </svg>
    ),
  },
] as const;

export type SocialProvider = (typeof providers)[number]["id"];

/**
 * Google and GitHub sign-in: the default for everyone, since it sends no email. Errors come back to /login.
 * `only` limits the buttons, e.g. to the providers an account already uses when it must sign in again.
 */
export function SocialSignIn({ callbackURL, only }: { callbackURL: string; only?: readonly SocialProvider[] }) {
  const shown = only ? providers.filter((p) => only.includes(p.id)) : providers;
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  async function signIn(provider: SocialProvider) {
    setPending(provider);
    setFailed(false);
    // On success the browser is already on its way to the provider, so only an error comes back here.
    const { error } = await authClient.signIn.social({ provider, callbackURL, errorCallbackURL: "/login" });
    if (!error) return;
    setPending(null);
    setFailed(true);
  }

  // Side by side only when the container fits both labels on one line; stacked on the narrow login column and on phones.
  return (
    <div className="@container">
      <div className={`grid gap-2.5 ${shown.length > 1 ? "@md:grid-cols-2" : ""}`}>
        {shown.map((p) => (
          <button key={p.id} type="button" onClick={() => signIn(p.id)} disabled={pending !== null} className={button}>
            {p.icon}
            {pending === p.id ? "Redirecting…" : `Continue with ${p.label}`}
          </button>
        ))}
        {failed && (
          <p role="alert" className="text-sm text-accent @md:col-span-2">
            Couldn&apos;t start the sign-in. Try again in a moment.
          </p>
        )}
      </div>
    </div>
  );
}
