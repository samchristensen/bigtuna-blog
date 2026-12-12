"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { inputClass, primaryButton } from "@/components/ui-classes";
import { authClient } from "@/lib/auth-client";

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const newPassword = String(new FormData(e.currentTarget).get("password"));
    setPending(true);
    setError(null);
    const { error } = await authClient.resetPassword({ newPassword, token });
    if (error) {
      setPending(false);
      return setError(error.code === "PASSWORD_TOO_SHORT" ? "Use at least 10 characters." : "That link has expired. Ask for a new one from the sign-in page.");
    }
    router.replace("/login");
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 grid gap-2.5 text-left">
      <input
        name="password"
        type="password"
        required
        minLength={10}
        autoComplete="new-password"
        placeholder="New password (at least 10 characters)"
        aria-label="New password"
        className={`${inputClass} w-full`}
      />
      {error && (
        <p role="alert" className="text-sm text-accent">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className={primaryButton}>
        {pending ? "Saving…" : "Save password"}
      </button>
    </form>
  );
}
