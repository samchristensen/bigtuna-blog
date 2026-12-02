import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CommentActions } from "@/components/comment-form";
import { formatDate } from "@/lib/format";
import { listBannedEmails, listRecentComments } from "@/lib/comments";
import { requireOwner } from "@/lib/session";
import { AdminHeader } from "../admin-header";
import { UnbanButton } from "./unban-button";

export const metadata: Metadata = { title: "Comments" };

export default function AdminCommentsPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-6 pb-20">
      <AdminHeader current="/admin/comments" />
      <main>
        <Suspense fallback={<p className="py-10 text-muted">Loading…</p>}>
          <Moderation />
        </Suspense>
      </main>
    </div>
  );
}

async function Moderation() {
  await requireOwner();
  const [recent, banned] = await Promise.all([listRecentComments(), listBannedEmails()]);
  const owner = process.env.OWNER_EMAIL?.trim().toLowerCase();
  return (
    <>
      <h1 className="pb-4 pt-6 text-[26px] font-semibold tracking-tight">Comments</h1>
      {recent.length === 0 ? (
        <p className="py-10 text-center text-muted">No comments yet.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {recent.map((c) => (
            <li key={c.id} className="py-3.5 text-[15px]">
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted">
                <b className="font-semibold text-fg">{c.authorName}</b>
                <span>{c.authorEmail}</span>
                <span>· {formatDate(c.createdAt.toISOString())} on</span>
                <Link href={`/writing/${c.postSlug}#comments`} className="underline decoration-border underline-offset-4 hover:decoration-accent">
                  {c.postTitle || "Untitled"}
                </Link>
              </div>
              <p className="mt-1 whitespace-pre-wrap break-words">{c.body}</p>
              <CommentActions id={c.id} canBan={c.authorEmail.toLowerCase() !== owner} />
            </li>
          ))}
        </ul>
      )}

      <h2 className="pb-3 pt-12 text-xl font-semibold tracking-tight">Banned</h2>
      {banned.length === 0 ? (
        <p className="text-muted">Nobody is banned.</p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {banned.map((b) => (
            <li key={b.email} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="min-w-0 truncate">{b.email}</span>
              <span className="flex shrink-0 items-center gap-3 text-muted">
                {formatDate(b.createdAt.toISOString())}
                <UnbanButton email={b.email} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
