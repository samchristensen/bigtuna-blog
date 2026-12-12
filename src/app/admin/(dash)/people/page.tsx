import type { Metadata } from "next";
import { Suspense } from "react";
import { formatDate } from "@/lib/format";
import { listGroups } from "@/lib/groups";
import { listPeople, listUnattachedUsers } from "@/lib/people";
import { requireOwner } from "@/lib/session";
import { detachPersonAction, removePersonAction } from "../../actions";
import { ActionButton } from "../action-button";
import { Empty, Loading, PageHeader, Panel, num, table, td, th } from "../ui";
import { GroupCard, NewGroupForm } from "./groups-panel";
import { AddPersonForm, AttachForm } from "./people-forms";

export const metadata: Metadata = { title: "People" };

export default function AdminPeoplePage() {
  return (
    <>
      <PageHeader title="People" description="Anyone can sign in with Google or GitHub and comment. When someone signs up, they match the person with the same email; if they used another address, attach them below. Private posts still need their own invite." />
      <Suspense fallback={<Loading />}>
        <People />
      </Suspense>
    </>
  );
}

async function People() {
  await requireOwner();
  const [list, groups, unattached] = await Promise.all([listPeople(), listGroups(), listUnattachedUsers()]);
  const withoutAccount = list.filter((p) => !p.account).map((p) => ({ email: p.email, label: p.name || p.email }));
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
                    {p.account && (
                      <span className="block truncate text-xs text-muted">
                        Signed up as {p.account.name || p.account.email}
                        {p.account.email.toLowerCase() !== p.email && ` (${p.account.email})`}
                        {p.account.attached && (
                          <>
                            {" · "}
                            <ActionButton action={detachPersonAction.bind(null, p.email)} label="Detach" ariaLabel={`Detach the account from ${p.email}`} />
                          </>
                        )}
                      </span>
                    )}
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
      <Panel title={`Signed up, not on the list · ${unattached.length}`} className="mt-4" flush>
        {unattached.length === 0 ? (
          <Empty>Everyone who has an account is on the list.</Empty>
        ) : (
          <table className={`${table} min-w-[36rem]`}>
            <thead>
              <tr>
                <th className={th}>Account</th>
                <th className={`${th} ${num}`}>Comments</th>
                <th className={`${th} ${num}`}>Joined</th>
                <th className={th}>
                  <span className="sr-only">Attach to a person</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {unattached.map((u) => (
                <tr key={u.id}>
                  <td className={`${td} max-w-0 w-full`}>
                    <span className="block truncate">{u.name || u.email}</span>
                    {u.name && <span className="block truncate text-xs text-muted">{u.email}</span>}
                  </td>
                  <td className={`${td} ${num}`}>{u.comments}</td>
                  <td className={`${td} ${num} whitespace-nowrap text-muted`}>{formatDate(u.createdAt.toISOString())}</td>
                  <td className={`${td} text-right`}>
                    <AttachForm userId={u.id} options={withoutAccount} />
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
