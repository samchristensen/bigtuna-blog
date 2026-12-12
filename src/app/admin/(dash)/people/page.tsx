import type { Metadata } from "next";
import { Suspense } from "react";
import { formatDate } from "@/lib/format";
import { listGroups } from "@/lib/groups";
import { listPeople } from "@/lib/people";
import { requireOwner } from "@/lib/session";
import { removePersonAction } from "../../actions";
import { ActionButton } from "../action-button";
import { Empty, Loading, PageHeader, Panel, num, table, td, th } from "../ui";
import { GroupCard, NewGroupForm } from "./groups-panel";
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
  const [list, groups] = await Promise.all([listPeople(), listGroups()]);
  return (
    <>
      <Panel title={`Groups · ${groups.length}`}>
        <p className="mb-3 text-sm text-muted">
          A group is a set of email addresses. On a comment, choose Hide, then pick the groups that may still see it. Everyone else (the public) can&apos;t, and the author is never told.
        </p>
        <NewGroupForm />
      </Panel>
      {groups.length > 0 && (
        <Panel title="Members" className="mt-4" flush>
          <ul className="divide-y divide-border">
            {groups.map((g) => (
              <GroupCard key={g.id} group={g} suggestions={list.map((p) => p.email)} />
            ))}
          </ul>
        </Panel>
      )}
      <Panel title="Add someone" className="mt-4">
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
