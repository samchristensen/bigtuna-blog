import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CommentActions } from "@/components/comment-form";
import { formatDate } from "@/lib/format";
import { listBannedEmails, listRecentComments } from "@/lib/comments";
import { listGroups } from "@/lib/groups";
import { isOwnerEmail } from "@/lib/owner";
import { requireOwner } from "@/lib/session";
import { unbanEmailAction } from "../../actions";
import { ActionButton } from "../action-button";
import { Empty, Loading, PageHeader, Panel } from "../ui";

export const metadata: Metadata = { title: "Comments" };

export default function AdminCommentsPage() {
  return (
    <>
      <PageHeader title="Comments" description="The newest 100 across every post. Hide a comment from the public (the author still sees theirs), delete it, or ban its author to hide all of theirs." />
      <Suspense fallback={<Loading />}>
        <Moderation />
      </Suspense>
    </>
  );
}

async function Moderation() {
  await requireOwner();
  const [recent, banned, allGroups] = await Promise.all([listRecentComments(), listBannedEmails(), listGroups()]);
  const groups = allGroups.map((g) => ({ id: g.id, name: g.name }));
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Panel title={`Recent · ${recent.length}`} flush>
        {recent.length === 0 ? (
          <Empty>No comments yet.</Empty>
        ) : (
          <ul className="divide-y divide-border">
            {recent.map((c) => (
              <li key={c.id} className="px-4 py-3.5 text-[15px]">
                <div className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted">
                  <b className="font-semibold text-fg">{c.authorName}</b>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{c.authorEmail}</span>
                  {c.restricted && (
                    <span className="rounded-[5px] border border-border px-1.5 font-mono text-[10px] uppercase tracking-wide">
                      hidden
                      {c.groupIds.length > 0 ? ` · ${groups.filter((g) => c.groupIds.includes(g.id)).map((g) => g.name).join(", ")}` : ""}
                    </span>
                  )}
                  <span>on</span>
                  <Link href={`/writing/${c.postSlug}#comments`} className="text-fg underline decoration-border underline-offset-4 hover:decoration-accent">
                    {c.postTitle || "Untitled"}
                  </Link>
                  <span className="ml-auto font-mono text-xs">{formatDate(c.createdAt.toISOString())}</span>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words">{c.body}</p>
                <CommentActions
                  id={c.id}
                  canBan={!isOwnerEmail(c.authorEmail)}
                  visibility={{ restricted: c.restricted, groupIds: c.groupIds, groups }}
                />
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel title={`Banned · ${banned.length}`} flush>
        {banned.length === 0 ? (
          <Empty>Nobody is banned.</Empty>
        ) : (
          <ul className="divide-y divide-border">
            {banned.map((b) => (
              <li key={b.email} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block truncate">{b.email}</span>
                  <span className="block font-mono text-xs text-muted">{formatDate(b.createdAt.toISOString())}</span>
                </span>
                <ActionButton action={unbanEmailAction.bind(null, b.email)} label="Unban" ariaLabel={`Unban ${b.email}`} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
