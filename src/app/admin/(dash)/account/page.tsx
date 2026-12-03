import type { Metadata } from "next";
import { Suspense } from "react";
import { ConnectionList } from "@/components/connection-list";
import { SignOutButton } from "@/components/sign-out-button";
import { listConnections, toConnectionRow } from "@/lib/connections";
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
  const connections = (await listConnections(owner.id)).map(toConnectionRow);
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
      <div className="md:col-span-2">
        <Panel title="Connected assistants">
          <p className="mb-3 text-sm text-muted">
            Assistants connected to your account read every post, and with drafting they create and edit drafts. You get an email whenever one is connected. Disconnecting cuts it off at once.
          </p>
          <ConnectionList connections={connections} buttonClass={secondaryButton} />
        </Panel>
      </div>
    </div>
  );
}
