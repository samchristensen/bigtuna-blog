import type { Metadata } from "next";
import { Suspense } from "react";
import { ResetPasswordForm } from "./reset-form";

export const metadata: Metadata = { title: "Choose a new password", robots: { index: false } };

export default function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  return (
    <div className="mx-auto max-w-sm pt-20 text-center">
      <h1 className="text-[30px] font-extrabold tracking-[-0.035em]">New password</h1>
      <Suspense fallback={<div className="mt-2 h-32" />}>
        <Body searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Body({ searchParams }: { searchParams: PageProps<"/reset-password">["searchParams"] }) {
  const { token, error } = await searchParams;
  if (typeof token !== "string" || error) {
    return <p className="mt-4 text-muted">That link has expired or was already used. Ask for a new one from the sign-in page.</p>;
  }
  return <ResetPasswordForm token={token} />;
}
