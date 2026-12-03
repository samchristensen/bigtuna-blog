import type { Metadata } from "next";
import { Suspense } from "react";
import { formatDate } from "@/lib/format";
import { listPeople } from "@/lib/people";
import { requireOwner } from "@/lib/session";
import { removePersonAction } from "../../actions";
import { ActionButton } from "../action-button";
import { Empty, Loading, PageHeader, Panel, num, table, td, th } from "../ui";
import { AddPersonForm } from "./people-forms";

export const metadata: Metadata = { title: "People" };

export default function AdminPeoplePage() {
  return (
    <>
      <PageHeader title="People" description="Anyone can sign in with Google or GitHub and comment. People on this list can also sign in with an emailed link. Private posts still need their own invite." />
      <Suspense fallback={<Loading />}>
        <People />
      </Suspense>
    </>
  );
}

async function People() {
  await requireOwner();
  const list = await listPeople();
  return (
    <>
      <Panel title="Add someone">
        <AddPersonForm />
      </Panel>
      <Panel title={`On the list · ${list.length}`} className="mt-4" flush>
        {list.length === 0 ? (
          <Empty>Nobody yet. Only you can comment.</Empty>
        ) : (
          <table className={`${table} min-w-[36rem]`}>
            <thead>
              <tr>
                <th className={th}>Person</th>
                <th className={`${th} ${num}`}>Comments</th>
                <th className={`${th} ${num}`}>Added</th>
                <th className={th}>
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.email}>
                  <td className={`${td} max-w-0 w-full`}>
                    <span className="block truncate">{p.name || p.email}</span>
                    {p.name && <span className="block truncate text-xs text-muted">{p.email}</span>}
                  </td>
                  <td className={`${td} ${num}`}>{p.comments}</td>
                  <td className={`${td} ${num} whitespace-nowrap text-muted`}>{formatDate(p.createdAt.toISOString())}</td>
                  <td className={`${td} text-right`}>
                    <ActionButton
                      action={removePersonAction.bind(null, p.email)}
                      label="Remove"
                      ariaLabel={`Remove ${p.email}`}
                      confirmText={`Remove ${p.email}? They won't be able to comment anymore. Their comments stay.`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
