import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { listIdeas } from "@/lib/brainstorms";
import { formatDate } from "@/lib/format";
import { requireOwner } from "@/lib/session";
import { createIdeaAction } from "../../actions";
import { primaryButton } from "../../classes";
import { Empty, Loading, PageHeader, Panel, num, table, td, th } from "../ui";

export const metadata: Metadata = { title: "Ideas" };

export default function IdeasPage() {
  return (
    <>
      <PageHeader title="Ideas" description="Half-formed ideas to talk through with the writing assistant. Start a draft when one has a shape.">
        <form action={createIdeaAction}>
          <button type="submit" className={primaryButton}>
            New idea
          </button>
        </form>
      </PageHeader>
      <Suspense fallback={<Loading />}>
        <Ideas />
      </Suspense>
    </>
  );
}

async function Ideas() {
  await requireOwner();
  const ideas = await listIdeas();
  return (
    <Panel title={`Ideas · ${ideas.length}`} flush>
      {ideas.length === 0 ? (
        <Empty>No ideas yet. Start one and say what&apos;s on your mind.</Empty>
      ) : (
        <table className={`${table} min-w-[32rem]`}>
          <thead>
            <tr>
              <th className={th}>Idea</th>
              <th className={`${th} ${num}`}>Sections</th>
              <th className={`${th} ${num}`}>Messages</th>
              <th className={`${th} ${num}`}>Updated</th>
            </tr>
          </thead>
          <tbody>
            {ideas.map((idea) => (
              <tr key={idea.id} className="hover:bg-surface">
                <td className={`${td} w-full max-w-0`}>
                  <Link href={`/admin/ideas/${idea.id}`} className="block truncate font-medium no-underline hover:text-accent">
                    {idea.title || "Untitled idea"}
                  </Link>
                </td>
                <td className={`${td} ${num}`}>{idea.sections}</td>
                <td className={`${td} ${num}`}>{idea.messages}</td>
                <td className={`${td} ${num} whitespace-nowrap text-muted`}>{formatDate(idea.updatedAt.toISOString())}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
