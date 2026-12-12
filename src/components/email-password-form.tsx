"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { inputClass, primaryButton } from "./ui-classes";

const field = `${inputClass} w-full`;
const quiet = "cursor-pointer text-sm text-muted underline decoration-border underline-offset-4 hover:text-fg hover:decoration-accent";

type Mode = "signin" | "signup" | "forgot";

/**
 * Email and password: sign in, create an account, or ask for a reset link. A new account (and a sign-in
 * before verifying) emails a link first; nobody gets a session until the address is confirmed, because
 * private posts are granted by email. `next` is where a sign-in lands (an agent's OAuth request is a server
 * route, so it is left with a full navigation). The owner has no sign-up of their own: their account
 * exists already, so "create account" for that address just looks like any other.
 */
export function EmailPasswordForm({ next, allowSignUp = true }: { next: string; allowSignUp?: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signin");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ title: string; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  function go(m: Mode) {
    setMode(m);
    setError(null);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password") ?? "");
    // Honeypot: people never see this field, form-filling bots do. Pretend it worked.
    if (String(form.get("website") ?? "")) return setNotice({ title: "Check your email", text: "If that address works, a link is on its way." });
    setPending(true);
    setError(null);
    // After the link is clicked the person comes back signed in (autoSignInAfterVerification), here.
    const callbackURL = next;

    if (mode === "forgot") {
      const { error } = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
      setPending(false);
      if (error?.status === 429) return setError("Too many attempts. Wait a minute and try again.");
      return setNotice({ title: "Check your email", text: `If ${email} has an account, a link to choose a new password is on its way.` });
    }

    if (mode === "signup") {
      const { error } = await authClient.signUp.email({ email, password, name: String(form.get("name") ?? "").trim() || email.split("@")[0], callbackURL });
      setPending(false);
      if (error?.status === 429) return setError("Too many attempts. Wait a minute and try again.");
      if (error?.code === "PASSWORD_TOO_SHORT") return setError("Use at least 10 characters.");
      if (error?.code === "INVALID_EMAIL") return setError("That doesn't look like an email address.");
      if (error && error.status !== 422) return setError("Couldn't create the account. Try again in a moment.");
      // Same reply whether or not the address already had an account, so the form never reveals who does.
      return setNotice({ title: "Check your email", text: `I sent a link to ${email}. Click it to finish creating your account.` });
    }

    const { error } = await authClient.signIn.email({ email, password, callbackURL });
    setPending(false);
    if (error) {
      if (error.status === 403) {
        return setNotice({ title: "Confirm your email first", text: `I sent a new link to ${email}. Click it, then you're in.` });
      }
      return setError(error.status === 429 ? "Too many attempts. Wait a few seconds and try again." : "That email and password didn't match.");
    }
    // The OAuth authorize endpoint is a server route, not a page: leave the app for it. A #hash target
    // (the delete dialog) is read when the page loads, so it needs a real navigation too.
    if (next.startsWith("/api/") || next.includes("#")) return window.location.assign(next);
    router.push(next);
    router.refresh();
  }

  if (notice) {
    return (
      <div role="status" className="mt-6 rounded-xl border border-border bg-surface px-4 py-4 text-left text-[15px]">
        <p className="font-medium">{notice.title}</p>
        <p className="mt-1 text-muted">{notice.text}</p>
        <button
          type="button"
          className={`${quiet} mt-3`}
          onClick={() => {
            setNotice(null);
            go("signin");
          }}
        >
          Back to sign in
        </button>
      </div>
    );
  }

  const label = mode === "signup" ? "Create account" : mode === "forgot" ? "Email me a link" : "Sign in";
  return (
    <form onSubmit={onSubmit} className="relative mt-6 grid gap-2.5 text-left">
      {mode === "signup" && (
        <input name="name" type="text" autoComplete="name" maxLength={60} placeholder="Your name (shown on comments)" aria-label="Your name" className={field} />
      )}
      <input
        name="email"
        type="email"
        required
        autoComplete={mode === "signin" ? "username" : "email"}
        placeholder="you@example.com"
        aria-label="Email"
        className={field}
      />
      {mode !== "forgot" && (
        <input
          name="password"
          type="password"
          required
          minLength={mode === "signup" ? 10 : undefined}
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          placeholder={mode === "signup" ? "Password (at least 10 characters)" : "Password"}
          aria-label="Password"
          className={field}
        />
      )}
      <input name="website" type="text" tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] size-px opacity-0" />
      {error && (
        <p role="alert" className="text-sm text-accent">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className={primaryButton}>
        {pending ? "One moment…" : label}
      </button>
      <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
        {mode === "signin" && allowSignUp && (
          <button type="button" className={quiet} onClick={() => go("signup")}>
            New here? Create an account
          </button>
        )}
        {mode !== "signin" && (
          <button type="button" className={quiet} onClick={() => go("signin")}>
            I have an account
          </button>
        )}
        {mode === "signin" && (
          <button type="button" className={quiet} onClick={() => go("forgot")}>
            Forgot password?
          </button>
        )}
      </div>
    </form>
  );
}
