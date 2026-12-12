"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { EmailPasswordForm } from "@/components/email-password-form";
import { MagicLinkForm } from "@/components/magic-link-form";
import { SocialSignIn, type SocialProvider } from "@/components/social-sign-in";
import { inputClass } from "@/components/ui-classes";
import { email as contact } from "@/content/site";
import { callAction } from "@/lib/action-result";
import { authClient } from "@/lib/auth-client";
import { deleteAccountAction } from "./actions";

const HASH = "#delete-account";
const CONFIRM_WORD = "delete";

const outline = "cursor-pointer rounded-lg border border-border bg-bg px-3.5 py-2 text-sm font-medium hover:border-fg disabled:opacity-60";
const danger =
  "cursor-pointer rounded-lg border border-accent bg-accent px-3.5 py-2 text-sm font-medium text-bg hover:opacity-90 disabled:cursor-default disabled:opacity-50";

/**
 * "Delete account" and its confirmation in a modal <dialog>. A sign-in older than FRESH_SIGN_IN_MS
 * (lib/account.ts) gets a "sign in again" step first, with only the providers the account uses; signing
 * in comes back to /account#delete-account, which reopens the dialog. The server re-checks everything.
 */
export function DeleteAccount({
  email,
  fresh: freshAtLoad,
  providers,
  hasPassword,
  commentCount,
}: {
  email: string;
  fresh: boolean;
  providers: SocialProvider[];
  hasPassword: boolean;
  commentCount: number;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  // The server has the last word: a sign-in that went stale while the page was open turns this off.
  const [fresh, setFresh] = useState(freshAtLoad);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Close when hidden: visited routes stay in the DOM (<Activity>), and an open modal would keep the page inert.
  useLayoutEffect(() => {
    const d = dialog.current;
    return () => d?.close();
  }, []);

  // Back from signing in again: carry on where they left off.
  useEffect(() => {
    if (location.hash !== HASH) return;
    history.replaceState(null, "", location.pathname + location.search);
    dialog.current?.showModal();
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const res = await callAction(deleteAccountAction(typed.trim().toLowerCase()));
    if (!res.ok) {
      setPending(false);
      if ("signInAgain" in res) return setFresh(false);
      return setError(res.error);
    }
    // The sessions are already gone with the account; this clears the cookie. The refresh re-renders the header signed out.
    await authClient.signOut().catch(() => {});
    router.replace("/account/deleted");
    router.refresh();
  }

  const comments = commentCount === 1 ? "your comment" : commentCount > 1 ? `your ${commentCount} comments` : "any comments you write";

  return (
    <>
      <p className="mt-1 mb-4 text-sm text-muted">
        Removes your account, {comments}, and your sign-ins, right away. You can come back later as a new reader.
      </p>
      <button type="button" onClick={() => dialog.current?.showModal()} className={outline}>
        Delete account…
      </button>

      <dialog
        ref={dialog}
        aria-labelledby="delete-dialog-title"
        onClose={() => {
          setTyped("");
          setError(null);
        }}
        onClick={(e) => {
          if (e.target === dialog.current && !pending) dialog.current.close();
        }}
        className="m-auto w-[min(440px,calc(100vw-2rem))] rounded-2xl border border-border bg-bg p-0 text-fg shadow-2xl backdrop:bg-bg/70 backdrop:backdrop-blur-sm"
      >
        <div className="p-6">
          <h2 id="delete-dialog-title" className="text-lg font-semibold tracking-tight">
            Delete your account?
          </h2>
          <p className="mt-1 text-sm text-muted [overflow-wrap:anywhere]">{email}</p>

          {fresh ? (
            <form onSubmit={onSubmit} className="mt-4">
              <ul className="list-disc space-y-1 pl-5 text-[15px]">
                <li>Deleted: your account, your name, {comments}, and your sign-ins.</li>
                <li>Connected assistants lose access.</li>
                <li>Posts you read stay in the site&apos;s counts, without your name.</li>
              </ul>
              <p className="mt-3 text-[15px]">This can&apos;t be undone.</p>
              <label htmlFor="delete-confirm" className="mt-4 block text-sm text-muted">
                Type <b className="font-mono text-fg">{CONFIRM_WORD}</b> to confirm
              </label>
              <input
                id="delete-confirm"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                className={`${inputClass} mt-1.5 w-full`}
              />
              {error && (
                <p role="alert" className="mt-3 text-sm text-accent">
                  {error}
                </p>
              )}
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => dialog.current?.close()} disabled={pending} className={outline}>
                  Cancel
                </button>
                <button type="submit" disabled={pending || typed.trim().toLowerCase() !== CONFIRM_WORD} className={danger}>
                  {pending ? "Deleting…" : "Delete account"}
                </button>
              </div>
            </form>
          ) : (
            <div className="mt-4">
              <p className="text-[15px]">To make sure it&apos;s you, sign in again first. You&apos;ll come straight back here.</p>
              <div className="mt-4">
                {providers.length > 0 ? (
                  <SocialSignIn callbackURL={`/account${HASH}`} only={providers} />
                ) : hasPassword ? (
                  <EmailPasswordForm next={`/account${HASH}`} allowSignUp={false} />
                ) : (
                  <MagicLinkForm callbackURL={`/account${HASH}`} />
                )}
              </div>
              <p className="mt-3 text-sm text-muted">
                Can&apos;t sign in? Email{" "}
                <a href={`mailto:${contact}`} className="underline decoration-border underline-offset-4 hover:decoration-accent">
                  {contact}
                </a>{" "}
                and I&apos;ll delete it for you.
              </p>
              <div className="mt-5 flex justify-end">
                <button type="button" onClick={() => dialog.current?.close()} className={outline}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </dialog>
    </>
  );
}
