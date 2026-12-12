"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { addGroupMemberAction, createGroupAction, deleteGroupAction, removeGroupMemberAction } from "@/app/admin/actions";
import { field, primaryButton } from "@/app/admin/classes";
import { callAction, type ActionResult } from "@/lib/action-result";
import type { GroupRow } from "@/lib/groups";

const quiet = "cursor-pointer underline decoration-border underline-offset-4 hover:text-fg disabled:opacity-60";

/** Runs an action, refreshes on success, and keeps the failure for display. */
function useRun() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<ActionResult>, confirmText?: string) {
    if (confirmText && !confirm(confirmText)) return false;
    setPending(true);
    setError(null);
    try {
      const res = await callAction(action());
      if (!res.ok) {
        setError(res.error);
        return false;
      }
      router.refresh();
      return true;
    } finally {
      setPending(false);
    }
  }
  return { run, pending, error };
}

export function NewGroupForm() {
  const { run, pending, error } = useRun();
  return (
    <form
      className="grid gap-2.5"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (await run(() => createGroupAction(String(new FormData(form).get("name") ?? "")))) form.reset();
      }}
    >
      <div className="grid gap-2.5 sm:grid-cols-[1fr_auto]">
        <input name="name" type="text" required maxLength={40} autoComplete="off" placeholder="Group name, like Family" aria-label="Group name" className={field} />
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? "Adding…" : "Add group"}
        </button>
      </div>
      <p aria-live="polite" className="text-sm text-accent empty:hidden">
        {error}
      </p>
    </form>
  );
}

export function GroupCard({ group, suggestions }: { group: GroupRow; suggestions: string[] }) {
  const { run, pending, error } = useRun();
  const listId = useId();
  return (
    <li className="grid gap-2.5 px-4 py-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <b className="font-semibold">
          {group.name} <span className="font-normal text-muted">· {group.members.length}</span>
        </b>
        <button
          type="button"
          disabled={pending}
          className={`${quiet} text-sm`}
          aria-label={`Delete group ${group.name}`}
          onClick={() => run(() => deleteGroupAction(group.id), `Delete the group "${group.name}"? Comments shared with it stay hidden from everyone else.`)}
        >
          Delete group
        </button>
      </div>
      {group.members.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {group.members.map((email) => (
            <li key={email} className="flex items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5 text-sm">
              {email}
              <button
                type="button"
                disabled={pending}
                aria-label={`Remove ${email} from ${group.name}`}
                className="cursor-pointer text-muted hover:text-fg disabled:opacity-60"
                onClick={() => run(() => removeGroupMemberAction(group.id, email))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="grid gap-2.5 sm:grid-cols-[1fr_auto]"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          if (await run(() => addGroupMemberAction(group.id, String(new FormData(form).get("email") ?? "")))) form.reset();
        }}
      >
        <input
          name="email"
          type="email"
          required
          list={listId}
          autoComplete="off"
          placeholder="Add an email to this group"
          aria-label={`Add an email to ${group.name}`}
          className={field}
        />
        <datalist id={listId}>
          {suggestions.filter((s) => !group.members.includes(s)).map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <button type="submit" disabled={pending} className={primaryButton}>
          Add
        </button>
      </form>
      <p aria-live="polite" className="text-sm text-accent empty:hidden">
        {error}
      </p>
    </li>
  );
}
