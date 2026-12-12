import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { EmailPasswordForm } from "@/components/email-password-form";
import { MagicLinkForm } from "@/components/magic-link-form";
import { SocialSignIn } from "@/components/social-sign-in";
import { getViewer } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="mx-auto max-w-sm pt-20 text-center">
      <h1 className="text-[30px] font-extrabold tracking-[-0.035em]">Sign in</h1>
      <Suspense fallback={<div className="mt-2 h-48" />}>
        <Gate searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

// Parameters the OAuth provider adds when it signs an authorization request; the rest are the client's.
const SIGNING_PARAMS: Record<string, true> = { sig: true, ba_param: true, ba_iat: true, ba_pl: true };

/**
 * During an agent's OAuth sign-in (lib/auth.ts) the provider sends the person here with a signed copy
 * of the authorization request (`sig`). The auth client carries it through password and Google/GitHub
 * sign-ins and continues by itself; an emailed link cannot carry it, so every form also gets the
 * authorization URL to come back to, which picks the request up again now that there is a session.
 */
function resumeUrl(params: Record<string, string | string[] | undefined>): string | null {
  if (typeof params.sig !== "string") return null;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    // prompt=login would only send them back here.
    if (Object.hasOwn(SIGNING_PARAMS, key) || (key === "prompt" && value === "login")) continue;
    for (const v of Array.isArray(value) ? value : [value]) if (v !== undefined) query.append(key, v);
  }
  return `/api/auth/oauth2/authorize?${query}`;
}

/**
 * Signed-in visitors skip the forms: readers go home, the owner to the admin (unless an agent's sign-in
 * asks them to sign in again). A failed Google or GitHub sign-in lands here with `?error=`.
 */
async function Gate({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  const resume = resumeUrl(params);
  const viewer = await getViewer();
  if (viewer && !resume) redirect(viewer.isOwner ? "/admin" : "/");
  return (
    <>
      <p className="mt-2 text-muted">
        {resume ? "To connect your AI assistant. It will read the site as you." : "To comment. Only your name shows next to what you write."}
      </p>
      {params.error && (
        <p role="alert" className="mt-6 text-sm text-accent">
          That sign-in didn&apos;t go through. Try again.
        </p>
      )}
      <div className="mt-6">
        <SocialSignIn callbackURL={resume ?? "/"} />
      </div>
      <details className="mt-8 text-left">
        <summary className="cursor-pointer list-none text-center text-sm text-muted hover:text-fg">No Google or GitHub? Use an email and password</summary>
        {/* /login sends a signed-in visitor on: the owner to the admin, readers home. */}
        <EmailPasswordForm next={resume ?? "/login"} />
      </details>
      <details className="mt-4 text-left">
        <summary className="cursor-pointer list-none text-center text-sm text-muted hover:text-fg">Know me? Email me a link instead</summary>
        <MagicLinkForm callbackURL={resume ?? "/"} />
      </details>
    </>
  );
}
