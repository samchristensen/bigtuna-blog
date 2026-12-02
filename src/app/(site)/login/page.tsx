import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { MagicLinkForm } from "@/components/magic-link-form";
import { getViewer } from "@/lib/session";
import { PasswordForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function LoginPage() {
  return (
    <div className="mx-auto max-w-sm pt-20 text-center">
      <h1 className="text-[26px] font-semibold tracking-tight">Sign in</h1>
      <p className="mt-2 text-muted">For people I&apos;ve added or invited. Enter your email and I&apos;ll send you a link.</p>
      <Suspense fallback={<div className="mt-6 h-40" />}>
        <Gate />
      </Suspense>
    </div>
  );
}

/** Signed-in visitors skip the forms: readers go home, the owner to the admin. */
async function Gate() {
  const viewer = await getViewer();
  if (viewer) redirect(viewer.isOwner ? "/admin" : "/");
  return (
    <>
      <MagicLinkForm callbackURL="/" />
      <details className="mt-8 text-left">
        <summary className="cursor-pointer list-none text-center text-sm text-muted hover:text-fg">Owner sign-in with a password</summary>
        <PasswordForm />
      </details>
    </>
  );
}
