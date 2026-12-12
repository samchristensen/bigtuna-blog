"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { addPersonAction, attachPersonAction } from "@/app/admin/actions";
import { field, primaryButton } from "@/app/admin/classes";
import { callAction } from "@/lib/action-result";

/** One account that is no one on the list yet: pick the person it is and attach it. */
export function AttachForm({ userId, options }: { userId: string; options: { email: string; label: string }[] }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("person") ?? "");
    if (!email) return;
    setPending(true);
    setError(null);
    try {
      const res = await callAction(attachPersonAction({ email, userId }));
      if (!res.ok) return setError(res.error);
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  if (options.length === 0) return <span className="text-xs text-muted">Add them to the list first</span>;
  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-center justify-end gap-2">
      {error && (
        <span role="alert" className="text-accent">
          {error}
        </span>
      )}
      <select name="person" required defaultValue="" aria-label="Which person is this?" className={`${field} max-w-[12rem]`}>
        <option value="" disabled>
          Which person?
        </option>
        {options.map((o) => (
          <option key={o.email} value={o.email}>
            {o.label}
          </option>
        ))}
      </select>
      <button type="submit" disabled={pending} className={primaryButton}>
        {pending ? "Attaching…" : "Attach"}
      </button>
    </form>
  );
}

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
