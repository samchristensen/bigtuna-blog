"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { addPersonAction } from "@/app/admin/actions";
import { field, primaryButton } from "@/app/admin/classes";
import { callAction } from "@/lib/action-result";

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
    try {
      const res = await callAction(addPersonAction({ email: String(data.get("email")), name: String(data.get("name") ?? "") }));
      if (!res.ok) return setError(res.error);
      form.reset();
      form.querySelector<HTMLInputElement>("input[name=email]")?.focus();
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-2.5">
      <div className="grid gap-2.5 sm:grid-cols-[1fr_12rem_auto]">
        <input name="email" type="email" required autoComplete="off" placeholder="email@example.com" aria-label="Email" className={field} />
        <input name="name" type="text" maxLength={80} autoComplete="off" placeholder="Name (optional)" aria-label="Name" className={field} />
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
      <p aria-live="polite" className="text-sm text-accent empty:hidden">
        {error}
      </p>
    </form>
  );
}
