import type { Metadata } from "next";
import { Suspense } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import { requireOwner } from "@/lib/session";
import { secondaryButton } from "../../classes";
import { Loading, PageHeader, Panel } from "../ui";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Account" };

export default function AccountPage() {
  return (
    <>
      <PageHeader title="Account" />
      <Suspense fallback={<Loading />}>
        <Account />
      </Suspense>
    </>
  );
}

async function Account() {
  const owner = await requireOwner();
  return (
    <div className="grid max-w-3xl items-start gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Panel title="Change password">
        <p className="text-sm text-muted">Changing it signs out every other device.</p>
        <ChangePasswordForm email={owner.email} />
      </Panel>
      <Panel title="Signed in">
        <p className="text-sm [overflow-wrap:anywhere]">{owner.email}</p>
        <SignOutButton className={`${secondaryButton} mt-3`} />
      </Panel>
    </div>
  );
}
