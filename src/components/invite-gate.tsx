import { EmailPasswordForm } from "./email-password-form";
import { MagicLinkForm } from "./magic-link-form";
import { SocialSignIn } from "./social-sign-in";
import { SignOutButton } from "./sign-out-button";

/**
 * Shown instead of a post the viewer may not read. It is identical for private posts and for posts
 * that do not exist, so the page never reveals that a private post is there.
 */
export function InviteGate({ viewerEmail, callbackURL }: { viewerEmail: string | null; callbackURL: string }) {
  return (
    <div className="mx-auto max-w-md pt-20 text-center">
      <div className="mx-auto mb-5 grid size-12 place-items-center rounded-xl bg-accent-soft text-[22px] text-accent" aria-hidden>
        ⚿
      </div>
      <h1 className="text-[30px] font-extrabold tracking-[-0.035em]">This one&apos;s invite-only.</h1>
      {viewerEmail ? (
        <>
          <p className="mt-3 text-muted">
            You&apos;re signed in as <span className="text-fg">{viewerEmail}</span>, but this isn&apos;t shared with that address.
          </p>
          <p className="mt-4 text-sm text-muted">
            Wrong account? <SignOutButton redirectTo={callbackURL} />
          </p>
        </>
      ) : (
        <>
          <p className="mt-3 text-muted">Sign in with the email I sent your invite to.</p>
          <div className="mx-auto mt-6 max-w-sm">
            <SocialSignIn callbackURL={callbackURL} />
          </div>
          <p className="mt-6 text-sm text-muted">Or I&apos;ll email a sign-in link to that address:</p>
          <MagicLinkForm callbackURL={callbackURL} />
          <details className="mx-auto mt-5 max-w-sm text-left">
            <summary className="cursor-pointer list-none text-center text-sm text-muted hover:text-fg">Or use an email and password</summary>
            <EmailPasswordForm next={callbackURL} />
          </details>
          <p className="mt-5 text-sm text-muted">Not on the list? Ask whoever sent you here to get you added.</p>
        </>
      )}
    </div>
  );
}
