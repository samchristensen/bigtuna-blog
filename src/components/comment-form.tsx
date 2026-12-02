"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { addCommentAction, deleteCommentAction } from "@/app/(site)/writing/[slug]/actions";
import { banCommentAuthorAction } from "@/app/admin/actions";
import { COMMENT_MAX_CHARS, COMMENT_NAME_MAX_CHARS } from "@/content/site";
import { MagicLinkForm } from "./magic-link-form";

const field =
  "w-full rounded-lg border border-border bg-bg px-3.5 py-2.5 text-[15px] focus-visible:outline-2 focus-visible:outline-offset-1";
const quiet = "cursor-pointer text-muted underline decoration-border underline-offset-4 hover:text-fg disabled:opacity-60";

export function CommentForm({ slug, name }: { slug: string; name: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; text: string } | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setPending(true);
    setStatus(null);
    const res = await addCommentAction(slug, {
      body,
      name: String(form.get("name") ?? "") || undefined,
      website: String(form.get("website") ?? "") || undefined,
    });
    setPending(false);
    if (!res.ok) return setStatus({ error: true, text: res.error });
    setBody("");
    setStatus({ error: false, text: "Posted." });
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="relative grid gap-2.5">
      <label className="grid gap-1 text-sm text-muted">
        Name shown with your comment
        <input name="name" defaultValue={name} required maxLength={COMMENT_NAME_MAX_CHARS} autoComplete="name" className={`${field} text-fg`} />
      </label>
      <label className="sr-only" htmlFor="comment-body">
        Comment
      </label>
      <textarea
        id="comment-body"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={4}
        required
        maxLength={COMMENT_MAX_CHARS}
        placeholder="Say something kind (plain text)"
        className={`${field} resize-y`}
      />
      <input name="website" type="text" tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] size-px opacity-0" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted">
          {body.length > COMMENT_MAX_CHARS - 200 ? `${COMMENT_MAX_CHARS - body.length} characters left. ` : ""}
          Plain text. Be kind; I moderate.
        </p>
        <button
          type="submit"
          disabled={pending || !body.trim()}
          className="cursor-pointer rounded-lg border border-fg bg-fg px-3.5 py-2 text-sm font-medium text-bg disabled:opacity-60"
        >
          {pending ? "Posting…" : "Post comment"}
        </button>
      </div>
      <p role="status" aria-live="polite" className={`text-sm ${status?.error ? "text-accent" : "text-muted"}`}>
        {status?.text}
      </p>
    </form>
  );
}

export function CommentSignIn({ callbackURL }: { callbackURL: string }) {
  const [open, setOpen] = useState(false);
  if (open) {
    return (
      <div>
        <p className="text-[15px] text-muted">If I&apos;ve added you, I&apos;ll email you a sign-in link. No password, no account to set up.</p>
        <MagicLinkForm callbackURL={callbackURL} />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-[15px] text-muted">Comments are open to people I&apos;ve added. Sign in with the email I know you by.</p>
      <button type="button" onClick={() => setOpen(true)} className="cursor-pointer rounded-lg border border-fg bg-fg px-3.5 py-2 text-sm font-medium text-bg">
        Sign in to comment
      </button>
    </div>
  );
}

export function CommentActions({ id, canBan }: { id: string; canBan: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<{ ok: boolean; error?: string }>, question: string) {
    if (!confirm(question)) return;
    setPending(true);
    setError(null);
    const res = await action();
    setPending(false);
    if (!res.ok) return setError(res.error ?? "Something went wrong.");
    router.refresh();
  }

  return (
    <div className="mt-1.5 flex items-center gap-3 text-[13px]">
      <button type="button" disabled={pending} className={quiet} onClick={() => run(() => deleteCommentAction(id), "Delete this comment?")}>
        Delete
      </button>
      {canBan && (
        <button
          type="button"
          disabled={pending}
          className={quiet}
          onClick={() => run(() => banCommentAuthorAction(id), "Ban this person? Their comments disappear and they can't sign in or comment again.")}
        >
          Ban author
        </button>
      )}
      {error && (
        <span role="alert" className="text-accent">
          {error}
        </span>
      )}
    </div>
  );
}
