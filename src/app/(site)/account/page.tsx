import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ConnectionList } from "@/components/connection-list";
import { listConnections, toConnectionRow } from "@/lib/connections";
import { getViewer } from "@/lib/session";
import { siteOrigin } from "@/lib/site-url";

export const metadata: Metadata = { title: "Your account", robots: { index: false } };

const button = "cursor-pointer rounded-lg border border-border bg-bg px-3 py-1.5 text-sm font-medium hover:border-fg disabled:opacity-60";

export default function AccountPage() {
  return (
    <div className="mx-auto max-w-md pt-12">
      <h1 className="text-[26px] font-semibold tracking-tight">Your account</h1>
      <Suspense fallback={<div className="mt-6 h-40" />}>
        <Account />
      </Suspense>
    </div>
  );
}

async function Account() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  const connections = (await listConnections(viewer.id)).map(toConnectionRow);
  return (
    <>
      <p className="mt-2 text-muted [overflow-wrap:anywhere]">Signed in as {viewer.email}</p>
      <h2 className="mt-10 font-semibold">Connected assistants</h2>
      <p className="mt-1 mb-4 text-sm text-muted">
        AI assistants you connected (as a connector at <code className="text-fg">{siteOrigin()}/mcp</code>) read the site as you. Disconnecting one cuts it off at once.
      </p>
      <ConnectionList connections={connections} buttonClass={button} />
    </>
  );
}
