import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge } from "@/components/post-row";
import { isLive } from "@/lib/access";
import { formatCount, formatDate } from "@/lib/format";
import { listAllPosts } from "@/lib/posts";
import { requireOwner } from "@/lib/session";
import { postViewStats, statsRange } from "@/lib/views";
import { LocalDay } from "../local-day";
import { Empty, Loading, NewPostButton, PageHeader, Panel, num, table, td, th } from "../ui";
import { postFilter, postFilters, postsHref } from "./filters";

export const metadata: Metadata = { title: "Posts" };

export default function AdminPostsPage({ searchParams }: PageProps<"/admin/posts">) {
  return (
    <>
      <PageHeader title="Posts" description="Everything you have written, newest change first.">
        <NewPostButton />
      </PageHeader>
      <Suspense fallback={<Loading />}>
        <Posts searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Posts({ searchParams }: { searchParams: PageProps<"/admin/posts">["searchParams"] }) {
  await requireOwner();
  const { status } = await searchParams;
  const filter = postFilter(status);
  const [posts, stats] = await Promise.all([listAllPosts(), postViewStats(statsRange(30))]);
  const views = new Map(stats.map((s) => [s.id, s.views]));
  const shown = posts.filter(filter.match);

  return (
    <>
      <nav aria-label="Filter posts" className="mb-4 flex gap-1 overflow-x-auto">
        {postFilters.map((f) => (
          <Link
            key={f.key}
            href={postsHref(f.key)}
            aria-current={f === filter ? "page" : undefined}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-transparent px-3 py-1.5 text-sm text-muted no-underline hover:text-fg aria-[current=page]:border-border aria-[current=page]:bg-surface aria-[current=page]:text-fg"
          >
            {f.label}
            <span className="font-mono text-xs text-muted">{posts.filter(f.match).length}</span>
          </Link>
        ))}
      </nav>
      <Panel title={`${filter.label} · ${shown.length}`} flush>
        {shown.length === 0 ? (
          <Empty>{posts.length === 0 ? "No posts yet. Write the first one." : "Nothing here."}</Empty>
        ) : (
          <table className={`${table} min-w-[40rem]`}>
            <thead>
              <tr>
                <th className={th}>Title</th>
                <th className={th}>Status</th>
                <th className={`${th} ${num}`} title="Views in the last 30 days">Views 30d</th>
                <th className={`${th} ${num}`}>Updated</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id} className="hover:bg-surface">
                  <td className={`${td} max-w-0 w-full`}>
                    <Link href={`/admin/posts/${p.id}`} className="block truncate font-medium no-underline hover:text-accent">
                      {p.title || "Untitled"}
                    </Link>
                    <span className="block truncate font-mono text-xs text-muted">
                      /{p.slug}
                      {p.tags.length > 0 && ` · ${p.tags.join(" · ")}`}
                    </span>
                  </td>
                  <td className={td}>
                    <span className="flex items-center gap-1.5">
                      {isLive(p) ? (
                        <Badge variant="accent">published</Badge>
                      ) : p.status === "scheduled" && p.publishAt ? (
                        <Badge>
                          scheduled · <LocalDay iso={p.publishAt.toISOString()} />
                        </Badge>
                      ) : (
                        <Badge>draft</Badge>
                      )}
                      {p.visibility === "private" && <Badge>private</Badge>}
                    </span>
                  </td>
                  <td className={`${td} ${num}`}>
                    {views.has(p.id) ? (
                      <Link href={`/admin/stats/${p.id}`} className="no-underline hover:text-accent">
                        {formatCount(views.get(p.id) ?? 0)}
                      </Link>
                    ) : (
                      <span className="text-muted">–</span>
                    )}
                  </td>
                  <td className={`${td} ${num} whitespace-nowrap text-muted`}>{formatDate(p.updatedAt.toISOString())}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </>
  );
}
