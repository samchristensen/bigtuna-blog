"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";

// Must match emailAndPassword.minPasswordLength in src/lib/auth.ts (the server enforces it too).
const MIN_LENGTH = 12;
// Better Auth's default maxPasswordLength.
const MAX_LENGTH = 128;

const field =
  "w-full rounded-lg border border-border bg-bg px-3.5 py-2.5 text-[15px] focus-visible:outline-2 focus-visible:outline-offset-1 aria-invalid:border-accent";

type Status =
  | { kind: "idle" | "saving" | "saved" }
  | { kind: "error"; field: "current" | "next" | "confirm" | null; message: string };

export function ChangePasswordForm({ email }: { email: string }) {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const fieldError = (name: "current" | "next" | "confirm") =>
    status.kind === "error" && status.field === name ? status.message : null;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const currentPassword = String(data.get("currentPassword"));
    const newPassword = String(data.get("newPassword"));
    if (newPassword.length < MIN_LENGTH) {
      return setStatus({ kind: "error", field: "next", message: `Use at least ${MIN_LENGTH} characters.` });
    }
    if (newPassword !== String(data.get("confirmPassword"))) {
      return setStatus({ kind: "error", field: "confirm", message: "The two new passwords don't match." });
    }
    if (newPassword === currentPassword) {
      return setStatus({ kind: "error", field: "next", message: "The new password is the same as the current one." });
    }
    setStatus({ kind: "saving" });
    const { error } = await authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true });
    if (!error) {
      form.reset();
      return setStatus({ kind: "saved" });
    }
    if (error.code === "INVALID_PASSWORD") {
      return setStatus({ kind: "error", field: "current", message: "The current password is wrong." });
    }
    if (error.code === "PASSWORD_TOO_SHORT" || error.code === "PASSWORD_TOO_LONG") {
      return setStatus({ kind: "error", field: "next", message: `Use ${MIN_LENGTH} to ${MAX_LENGTH} characters.` });
    }
    setStatus({
      kind: "error",
      field: null,
      message: error.status === 429 ? "Too many attempts. Wait a minute and try again." : "Couldn't change the password. Try again.",
    });
  }

  const current = fieldError("current");
  const next = fieldError("next");
  const confirm = fieldError("confirm");

  return (
    <form onSubmit={onSubmit} className="mt-6 grid gap-4" noValidate>
      {/* Lets password managers file the new password under the right account. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <div className="grid gap-1.5">
        <label htmlFor="current-password" className="text-sm font-medium">
          Current password
        </label>
        <input
          id="current-password"
          name="currentPassword"
          type="password"
          required
          autoComplete="current-password"
          aria-invalid={!!current}
          aria-describedby={current ? "current-password-error" : undefined}
          className={field}
        />
        {current && (
          <p id="current-password-error" className="text-sm text-accent">
            {current}
          </p>
        )}
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="new-password" className="text-sm font-medium">
          New password
        </label>
        <input
          id="new-password"
          name="newPassword"
          type="password"
          required
          minLength={MIN_LENGTH}
          maxLength={MAX_LENGTH}
          autoComplete="new-password"
          aria-invalid={!!next}
          aria-describedby={next ? "new-password-hint new-password-error" : "new-password-hint"}
          className={field}
        />
        <p id="new-password-hint" className="text-[13px] text-muted">
          At least {MIN_LENGTH} characters.
        </p>
        {next && (
          <p id="new-password-error" className="text-sm text-accent">
            {next}
          </p>
        )}
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="confirm-password" className="text-sm font-medium">
          Confirm new password
        </label>
        <input
          id="confirm-password"
          name="confirmPassword"
          type="password"
          required
          autoComplete="new-password"
          aria-invalid={!!confirm}
          aria-describedby={confirm ? "confirm-password-error" : undefined}
          className={field}
        />
        {confirm && (
          <p id="confirm-password-error" className="text-sm text-accent">
            {confirm}
          </p>
        )}
      </div>
      <button
        type="submit"
        disabled={status.kind === "saving"}
        className="cursor-pointer rounded-lg border border-fg bg-fg px-3.5 py-2.5 text-sm font-medium text-bg disabled:opacity-60"
      >
        {status.kind === "saving" ? "Changing…" : "Change password"}
      </button>
      <p role="status" aria-live="polite" className="min-h-5 text-sm">
        {status.kind === "saved" && "Password changed. Other devices have been signed out."}
        {status.kind === "error" && (
          <span className="text-accent">{status.field ? "Fix the highlighted field and try again." : status.message}</span>
        )}
      </p>
    </form>
  );
}
