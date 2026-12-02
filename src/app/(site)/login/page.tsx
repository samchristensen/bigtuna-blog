import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { MagicLinkForm } from "@/components/magic-link-form";
import { getViewer } from "@/lib/session";
import { PasswordForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

/** Only same-site paths are honored as a post-login destination. */
function safeNext(next: string | string[] | undefined) {
  const value = Array.isArray(next) ? next[0] : next;
  return value && value.startsWith("/") && !value.startsWith("//") ? value : undefined;
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <div className="mx-auto max-w-sm pt-20 text-center">
      <h1 className="text-[26px] font-semibold tracking-tight">Sign in</h1>
      <p className="mt-2 text-muted">For people I&apos;ve added or invited. Enter your email and I&apos;ll send you a link.</p>
      <Suspense fallback={<div className="mt-6 h-40" />}>
        <Gate searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Gate({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const next = safeNext((await searchParams).next);
  const viewer = await getViewer();
  if (viewer) redirect(next ?? (viewer.isOwner ? "/admin" : "/"));
  return (
    <>
      <MagicLinkForm callbackURL={next ?? "/"} />
      <details className="mt-8 text-left">
        <summary className="cursor-pointer list-none text-center text-sm text-muted hover:text-fg">Owner sign-in with a password</summary>
        <PasswordForm redirectTo={next ?? "/admin"} />
      </details>
    </>
  );
}
