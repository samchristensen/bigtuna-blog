import type { Metadata } from "next";
import { Suspense } from "react";
import { formatDate } from "@/lib/format";
import { listPeople } from "@/lib/people";
import { requireOwner } from "@/lib/session";
import { AdminHeader } from "../admin-header";
import { AddPersonForm, RemovePersonButton } from "./people-forms";

export const metadata: Metadata = { title: "People" };

export default function AdminPeoplePage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-6 pb-20">
      <AdminHeader current="/admin/people" />
      <main>
        <h1 className="pt-6 text-[26px] font-semibold tracking-tight">People</h1>
        <p className="mt-2 pb-5 text-muted">
          People on this list can sign in and comment. Private posts still need their own invite.
        </p>
        <Suspense fallback={<p className="py-10 text-muted">Loading…</p>}>
          <People />
        </Suspense>
      </main>
    </div>
  );
}

async function People() {
  await requireOwner();
  const list = await listPeople();
  return (
    <>
      <AddPersonForm />
      {list.length === 0 ? (
        <p className="py-10 text-center text-muted">Nobody yet. Only you can comment.</p>
      ) : (
        <ul className="mt-6 divide-y divide-border border-y border-border">
          {list.map((p) => (
            <li key={p.email} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-3">
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {p.name && <b className="mr-2 font-semibold">{p.name}</b>}
                <span className={p.name ? "text-sm text-muted" : ""}>{p.email}</span>
              </span>
              <span className="flex shrink-0 items-center gap-3 text-sm text-muted">
                <span>
                  {p.comments} {p.comments === 1 ? "comment" : "comments"} · added {formatDate(p.createdAt.toISOString())}
                </span>
                <RemovePersonButton email={p.email} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
