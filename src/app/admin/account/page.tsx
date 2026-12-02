import type { Metadata } from "next";
import { Suspense } from "react";
import { requireOwner } from "@/lib/session";
import { AdminHeader } from "../admin-header";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Account" };

export default function AccountPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-6">
      <AdminHeader current="/admin/account" />
      <main>
        <Suspense fallback={<p className="py-10 text-muted">Loading…</p>}>
          <Account />
        </Suspense>
      </main>
    </div>
  );
}

async function Account() {
  const owner = await requireOwner();
  return (
    <div className="max-w-sm pt-6">
      <h1 className="text-[26px] font-semibold tracking-tight">Change password</h1>
      <p className="mt-2 text-muted">
        Signed in as <span className="text-fg">{owner.email}</span>. Changing it signs out every other device.
      </p>
      <ChangePasswordForm email={owner.email} />
    </div>
  );
}
