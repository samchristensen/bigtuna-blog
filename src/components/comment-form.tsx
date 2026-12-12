"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { addCommentAction, deleteCommentAction } from "@/app/(site)/writing/[slug]/actions";
import { banCommentAuthorAction, setCommentVisibilityAction } from "@/app/admin/actions";
import { COMMENT_MAX_CHARS, COMMENT_NAME_MAX_CHARS } from "@/content/site";
import { callAction, type ActionResult } from "@/lib/action-result";
import { EmailPasswordForm } from "./email-password-form";
import { MagicLinkForm } from "./magic-link-form";
import { SocialSignIn } from "./social-sign-in";
import { inputClass, primaryButton } from "./ui-classes";

const field = `${inputClass} w-full`;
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
    const res = await callAction(
      addCommentAction(slug, {
        body,
        name: String(form.get("name") ?? "") || undefined,
        website: String(form.get("website") ?? "") || undefined,
      }),
    );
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
        <button type="submit" disabled={pending || !body.trim()} className={primaryButton}>
          {pending ? "Posting…" : "Post comment"}
        </button>
      </div>
      <p role="status" aria-live="polite" className={`text-sm ${status?.error ? "text-accent" : "text-muted"}`}>
        {status?.text}
      </p>
    </form>
  );
}

/** Google and GitHub first; an emailed link is the fallback for people I know. */
export function CommentSignIn({ callbackURL }: { callbackURL: string }) {
  const [open, setOpen] = useState<"password" | "link" | null>(null);
  return (
    <div>
      <p className="mb-3 text-[15px] text-muted">Sign in to comment. Only your name shows next to what you write.</p>
      <div className="max-w-md">
        <SocialSignIn callbackURL={callbackURL} />
      </div>
      {open === "password" && (
        <div className="max-w-sm">
          <EmailPasswordForm next={callbackURL} />
        </div>
      )}
      {open === "link" && (
        <div className="max-w-sm">
          <MagicLinkForm callbackURL={callbackURL} autoFocus />
        </div>
      )}
      {open === null && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <button type="button" onClick={() => setOpen("password")} className={quiet}>
            Use an email and password
          </button>
          <button type="button" onClick={() => setOpen("link")} className={quiet}>
            Know me? Email me a link instead
          </button>
        </div>
      )}
    </div>
  );
}

/** What the owner sees and sets for one comment: hidden or not, and the groups that still see it. */
export type CommentVisibility = { restricted: boolean; groupIds: string[]; groups: { id: string; name: string }[] };

/** Owner only. Hide a comment from the public, optionally showing it to groups. The author still sees their own. */
function VisibilityEditor({ id, v, onDone }: { id: string; v: CommentVisibility; onDone: () => void }) {
  const router = useRouter();
  const [restricted, setRestricted] = useState(v.restricted);
  const [groupIds, setGroupIds] = useState(v.groupIds);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setPending(true);
    setError(null);
    const res = await callAction(setCommentVisibilityAction(id, { restricted, groupIds: restricted ? groupIds : [] }));
    setPending(false);
    if (!res.ok) return setError(res.error);
    onDone();
    router.refresh();
  }

  return (
    <fieldset className="mt-2 grid gap-1.5 rounded-lg border border-border p-3 text-sm">
      <legend className="px-1 text-xs text-muted">Who can see this comment</legend>
      <label className="flex items-center gap-2">
        <input type="radio" name={`vis-${id}`} checked={!restricted} onChange={() => setRestricted(false)} /> Everyone
      </label>
      <label className="flex items-center gap-2">
        <input type="radio" name={`vis-${id}`} checked={restricted} onChange={() => setRestricted(true)} /> Hidden from the public
        <span className="text-xs text-muted">(you and the author still see it; they aren&apos;t told)</span>
      </label>
      {restricted && (
        <div className="ml-6 grid gap-1">
          {v.groups.length === 0 ? (
            <p className="text-xs text-muted">Make groups on the People page to show it to some people.</p>
          ) : (
            <>
              <span className="text-xs text-muted">Also show it to:</span>
              {v.groups.map((g) => (
                <label key={g.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={groupIds.includes(g.id)}
                    onChange={(e) => setGroupIds(e.target.checked ? [...groupIds, g.id] : groupIds.filter((x) => x !== g.id))}
                  />
                  {g.name}
                </label>
              ))}
            </>
          )}
        </div>
      )}
      <div className="mt-1 flex items-center gap-3">
        <button type="button" disabled={pending} className={quiet} onClick={save}>
          {pending ? "Saving…" : "Save"}
        </button>
        <button type="button" disabled={pending} className={quiet} onClick={onDone}>
          Cancel
        </button>
        {error && (
          <span role="alert" className="text-accent">
            {error}
          </span>
        )}
      </div>
    </fieldset>
  );
}

export function CommentActions({ id, canBan, visibility }: { id: string; canBan: boolean; visibility?: CommentVisibility }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  async function run(action: () => Promise<ActionResult>, question: string) {
    if (!confirm(question)) return;
    setPending(true);
    setError(null);
    const res = await callAction(action());
    setPending(false);
    if (!res.ok) return setError(res.error);
    router.refresh();
  }

  return (
    <>
    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[13px]">
      <button type="button" disabled={pending} className={quiet} onClick={() => run(() => deleteCommentAction(id), "Delete this comment?")}>
        Delete
      </button>
      {visibility && (
        <button type="button" aria-expanded={editing} className={quiet} onClick={() => setEditing(!editing)}>
          {visibility.restricted ? "Change who sees it" : "Hide"}
        </button>
      )}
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
    {visibility && editing && <VisibilityEditor id={id} v={visibility} onDone={() => setEditing(false)} />}
    </>
  );
}
