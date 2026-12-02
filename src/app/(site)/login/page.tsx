import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getViewer } from "@/lib/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function LoginPage() {
  return (
    <div className="mx-auto max-w-sm pt-20 text-center">
      <h1 className="text-[26px] font-semibold tracking-tight">Sign in</h1>
      <p className="mt-2 text-muted">Owner access for now. Invite-only readers get magic links later.</p>
      <Suspense fallback={<div className="mt-6 h-40" />}>
        <Gate />
      </Suspense>
    </div>
  );
}

async function Gate() {
  const viewer = await getViewer();
  if (viewer?.isOwner) redirect("/admin");
  return <LoginForm />;
}
