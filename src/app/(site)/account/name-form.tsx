"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { inputClass, primaryButton } from "@/components/ui-classes";
import { COMMENT_NAME_MAX_CHARS } from "@/content/site";
import { callAction } from "@/lib/action-result";
import { renameAccountAction } from "./actions";

/** The name shown next to the reader's comments. */
export function NameForm({ name }: { name: string }) {
  const router = useRouter();
  const [value, setValue] = useState(name);
  const [saved, setSaved] = useState(name);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setStatus(null);
    const res = await callAction(renameAccountAction(value));
    setPending(false);
    if (!res.ok) return setStatus({ text: res.error, error: true });
    setValue(res.name);
    setSaved(res.name);
    setStatus({ text: "Saved." });
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="flex flex-wrap gap-2">
        <label htmlFor="account-name" className="sr-only">
          Your name
        </label>
        <input
          id="account-name"
          name="name"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setStatus(null);
          }}
          maxLength={COMMENT_NAME_MAX_CHARS}
          autoComplete="name"
          required
          className={`${inputClass} min-w-0 flex-1 basis-56`}
        />
        <button type="submit" disabled={pending || !value.trim() || value.trim() === saved} className={primaryButton}>
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
      <p role="status" aria-live="polite" className={`mt-2 text-sm ${status?.error ? "text-accent" : "text-muted"}`}>
        {status?.text}
      </p>
    </form>
  );
}
