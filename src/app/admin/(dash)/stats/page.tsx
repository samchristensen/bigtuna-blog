import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge } from "@/components/post-row";
import { formatCount, formatDate, formatDuration, formatShare } from "@/lib/format";
import { requireOwner } from "@/lib/session";
import { dailyViews, postViewStats, statsRange, topReferrers, viewTotals } from "@/lib/views";
import { Empty, Loading, PageHeader, Panel, parsePeriod, PeriodTabs, ReferrerList, StatStrip, num, table, td, th, ViewsChart } from "../ui";

export const metadata: Metadata = { title: "Stats" };

export default function AdminStatsPage({ searchParams }: PageProps<"/admin/stats">) {
  return (
    <Suspense fallback={<Loading />}>
      <Stats searchParams={searchParams} />
    </Suspense>
  );
}

async function Stats({ searchParams }: { searchParams: PageProps<"/admin/stats">["searchParams"] }) {
  await requireOwner();
  const range = statsRange(parsePeriod((await searchParams).days));
  const [totals, daily, perPost, referrers] = await Promise.all([viewTotals(range), dailyViews(range), postViewStats(range), topReferrers(range, 15)]);

  return (
    <>
      <PageHeader title="Stats" description={`Post views in the last ${range.days} days (UTC), by everyone but you.`}>
        <PeriodTabs current={range.days} basePath="/admin/stats" />
      </PageHeader>

      <StatStrip totals={totals} days={range.days} />

      <Panel title="Views per day">
        <ViewsChart days={daily} />
      </Panel>

      <Panel title="Posts" className="mt-4" flush>
        {perPost.length === 0 ? (
          <Empty>No views in this period.</Empty>
        ) : (
          <table className={`${table} min-w-[52rem]`}>
            <thead>
              <tr>
                <th className={th}>Post</th>
                <th className={`${th} ${num}`}>Views</th>
                <th className={`${th} ${num}`}>Visitors</th>
                <th className={`${th} ${num}`}>Anonymous</th>
                <th className={`${th} ${num}`}>Readers</th>
                <th className={`${th} ${num}`}>Median read</th>
                <th className={`${th} ${num}`}>Read to end</th>
                <th className={`${th} ${num}`}>Last view</th>
              </tr>
            </thead>
            <tbody>
              {perPost.map((p) => (
                <tr key={p.id} className="hover:bg-surface">
                  <td className={`${td} max-w-0 w-full`}>
                    <span className="flex items-center gap-2">
                      <Link href={`/admin/stats/${p.id}`} className="min-w-0 truncate font-medium no-underline hover:text-accent">
                        {p.title || "Untitled"}
                      </Link>
                      {p.visibility === "private" && <Badge>private</Badge>}
                    </span>
                  </td>
                  <td className={`${td} ${num}`}>{formatCount(p.views)}</td>
                  <td className={`${td} ${num}`}>{formatCount(p.visitors)}</td>
                  <td className={`${td} ${num}`}>{formatShare(p.anonymousViews / p.views)}</td>
                  <td className={`${td} ${num}`}>{formatCount(p.readers)}</td>
                  <td className={`${td} ${num}`}>{formatDuration(p.medianEngagedMs)}</td>
                  <td className={`${td} ${num}`}>{formatShare(p.readToEnd)}</td>
                  <td className={`${td} ${num} whitespace-nowrap text-muted`}>{formatDate(p.lastViewAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Panel title="Referrers" flush>
          <ReferrerList rows={referrers} />
        </Panel>
        <Panel title="How this is counted">
          <ul className="grid list-disc gap-1.5 pl-4 text-sm text-muted marker:text-border">
            <li>A view is one load of a post page with JavaScript on. Bots, previews, and your own visits are left out.</li>
            <li>No cookies. A visitor is a browser on one day (a hash of IP and browser with a salt deleted daily), so a person reading on three days counts three times.</li>
            <li>Readers are people signed in with a magic link; their names are on each post&apos;s page. Everyone else is anonymous.</li>
            <li>Read time counts only while the tab is visible and someone has scrolled, moved, or typed in the last minute.</li>
            <li>Read to end means scrolling to 90% of the post text. Referrers are recorded only when a visit starts on the post.</li>
          </ul>
        </Panel>
      </div>
    </>
  );
}
