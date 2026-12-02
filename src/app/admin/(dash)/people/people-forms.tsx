"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { addPersonAction, removePersonAction } from "@/app/admin/actions";

const field =
  "min-w-0 rounded-lg border border-border bg-bg px-3.5 py-2.5 text-[15px] focus-visible:outline-2 focus-visible:outline-offset-1";

export function AddPersonForm() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setError(null);
    const res = await addPersonAction({ email: String(data.get("email")), name: String(data.get("name") ?? "") });
    setPending(false);
    if (!res.ok) return setError(res.error);
    form.reset();
    form.querySelector<HTMLInputElement>("input[name=email]")?.focus();
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-2.5">
      <div className="grid gap-2.5 sm:grid-cols-[1fr_12rem_auto]">
        <input name="email" type="email" required autoComplete="off" placeholder="email@example.com" aria-label="Email" className={field} />
        <input name="name" type="text" maxLength={80} autoComplete="off" placeholder="Name (optional)" aria-label="Name" className={field} />
        <button
          type="submit"
          disabled={pending}
          className="cursor-pointer rounded-lg border border-fg bg-fg px-4 py-2.5 text-sm font-medium text-bg disabled:opacity-60"
        >
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
      <p aria-live="polite" className="text-sm text-accent empty:hidden">
        {error}
      </p>
    </form>
  );
}

export function RemovePersonButton({ email }: { email: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      disabled={pending}
      className="cursor-pointer underline decoration-border underline-offset-4 hover:text-fg disabled:opacity-60"
      onClick={async () => {
        if (!confirm(`Remove ${email}? They won't be able to comment anymore. Their comments stay.`)) return;
        setPending(true);
        const res = await removePersonAction(email);
        setPending(false);
        if (res.ok) router.refresh();
        else alert(res.error);
      }}
    >
      Remove
    </button>
  );
}
