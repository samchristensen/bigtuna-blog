import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { MagicLinkForm } from "@/components/magic-link-form";
import { SocialSignIn } from "@/components/social-sign-in";
import { getViewer } from "@/lib/session";
import { PasswordForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="mx-auto max-w-sm pt-20 text-center">
      <h1 className="text-[26px] font-semibold tracking-tight">Sign in</h1>
      <p className="mt-2 text-muted">To comment. Only your name shows next to what you write.</p>
      <Suspense fallback={<div className="mt-6 h-40" />}>
        <Gate searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/**
 * Signed-in visitors skip the forms: readers go home, the owner to the admin. A failed Google or
 * GitHub sign-in lands here with `?error=`.
 */
async function Gate({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const viewer = await getViewer();
  if (viewer) redirect(viewer.isOwner ? "/admin" : "/");
  const { error } = await searchParams;
  return (
    <>
      {error && (
        <p role="alert" className="mt-6 text-sm text-accent">
          That sign-in didn&apos;t go through. Try again.
        </p>
      )}
      <div className="mt-6">
        <SocialSignIn callbackURL="/" />
      </div>
      <details className="mt-8 text-left">
        <summary className="cursor-pointer list-none text-center text-sm text-muted hover:text-fg">Know me? Email me a link instead</summary>
        <MagicLinkForm callbackURL="/" />
      </details>
      <details className="mt-4 text-left">
        <summary className="cursor-pointer list-none text-center text-sm text-muted hover:text-fg">Owner sign-in with a password</summary>
        <PasswordForm />
      </details>
    </>
  );
}
