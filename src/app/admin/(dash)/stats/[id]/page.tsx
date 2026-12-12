import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { Badge } from "@/components/post-row";
import { formatCount, formatDate, formatDuration } from "@/lib/format";
import { requireOwner } from "@/lib/session";
import { dailyViews, getStatsPost, postReaders, statsRange, topReferrers, viewTotals } from "@/lib/views";
import { secondaryButton } from "../../../classes";
import { Empty, Loading, OwnToggle, PageHeader, Panel, parseOwn, parsePeriod, PeriodTabs, ReferrerList, StatStrip, num, table, td, th, ViewsChart } from "../../ui";

export const metadata: Metadata = { title: "Post stats" };

export default function PostStatsPage({ params, searchParams }: PageProps<"/admin/stats/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <PostStats params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function PostStats({ params, searchParams }: Pick<PageProps<"/admin/stats/[id]">, "params" | "searchParams">) {
  await requireOwner();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const post = await getStatsPost(id);
  if (!post) notFound();
  const query = await searchParams;
  const range = statsRange(parsePeriod(query.days), { includeOwn: parseOwn(query.own) });
  const [totals, daily, referrers, readers] = await Promise.all([viewTotals(range, id), dailyViews(range, id), topReferrers(range, 10, id), postReaders(id, range.includeOwn)]);
  const unopened = readers.filter((r) => r.views === 0).length;

  return (
    <>
      <p className="mb-1 font-mono text-xs text-muted">
        <Link href={`/admin/stats?days=${range.days}${range.includeOwn ? "&own=1" : ""}`} className="text-muted no-underline hover:text-fg">
          Stats
        </Link>{" "}
        / post
      </p>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {post.title || "Untitled"}
            {post.visibility === "private" && <Badge>private</Badge>}
          </span>
        }
        description={`Last ${range.days} days (UTC)${range.includeOwn ? ", including your own visits" : ", without your own visits"}. Readers below are all time.`}
      >
        <OwnToggle days={range.days} basePath={`/admin/stats/${id}`} includeOwn={range.includeOwn} />
        <PeriodTabs current={range.days} basePath={`/admin/stats/${id}`} includeOwn={range.includeOwn} />
        <Link href={`/admin/posts/${id}`} className={secondaryButton}>
          Edit
        </Link>
        <a href={`/writing/${post.slug}`} target="_blank" rel="noopener" className={secondaryButton}>
          View ↗
        </a>
      </PageHeader>

      <StatStrip totals={totals} days={range.days} />

      <Panel title="Views per day">
        <ViewsChart days={daily} />
      </Panel>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Panel title="Referrers" flush>
          <ReferrerList rows={referrers} />
        </Panel>
        <Panel
          title={post.visibility === "private" ? "Invited and signed-in readers" : "Signed-in readers"}
          action={unopened > 0 ? <span className="text-xs text-muted">{unopened} not opened yet</span> : undefined}
          flush
        >
          {readers.length === 0 ? (
            <Empty>No signed-in readers yet. Anonymous visitors are never named.</Empty>
          ) : (
            <table className={`${table} min-w-[34rem]`}>
              <thead>
                <tr>
                  <th className={th}>Reader</th>
                  <th className={`${th} ${num}`}>Views</th>
                  <th className={`${th} ${num}`}>Furthest</th>
                  <th className={`${th} ${num}`}>Time</th>
                  <th className={`${th} ${num}`}>Last view</th>
                </tr>
              </thead>
              <tbody>
                {readers.map((r) => (
                  <tr key={r.email} className={r.views === 0 ? "text-muted" : undefined}>
                    <td className={`${td} max-w-0 w-full`}>
                      <span className="block truncate">{r.name || r.email}</span>
                      {r.name && <span className="block truncate text-xs text-muted">{r.email}</span>}
                    </td>
                    {r.lastViewAt === null ? (
                      <td className={`${td} ${num}`} colSpan={4}>
                        Not opened yet
                      </td>
                    ) : (
                      <>
                        <td className={`${td} ${num}`}>{formatCount(r.views)}</td>
                        <td className={`${td} ${num}`}>{r.furthestPct}%</td>
                        <td className={`${td} ${num}`}>{formatDuration(r.engagedMs)}</td>
                        <td className={`${td} ${num} whitespace-nowrap text-muted`}>{formatDate(r.lastViewAt)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </>
  );
}
