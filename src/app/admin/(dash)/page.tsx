import Link from "next/link";
import { Suspense } from "react";
import { Badge } from "@/components/post-row";
import { isLive } from "@/lib/access";
import { listRecentComments } from "@/lib/comments";
import { formatCount, formatDate, formatDay, formatShare } from "@/lib/format";
import { listPeople } from "@/lib/people";
import { listAllPosts } from "@/lib/posts";
import { requireOwner } from "@/lib/session";
import { dailyViews, postViewStats, statsRange, topReferrers, viewTotals } from "@/lib/views";
import { createPostAction } from "../actions";
import { Empty, Loading, PageHeader, Panel, PanelLink, primaryButton, ReferrerList, secondaryButton, StatStrip, num, table, td, th, ViewsChart } from "./ui";

export default function AdminOverview() {
  return (
    <Suspense fallback={<Loading />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  await requireOwner();
  const range = statsRange(30);
  const [totals, daily, perPost, referrers, posts, comments, people] = await Promise.all([
    viewTotals(range),
    dailyViews(range),
    postViewStats(range),
    topReferrers(range, 6),
    listAllPosts(),
    listRecentComments(5),
    listPeople(),
  ]);

  const live = posts.filter((p) => isLive(p));
  const scheduled = posts
    .flatMap((p) => (p.status === "scheduled" && p.publishAt && !isLive(p) ? [{ id: p.id, title: p.title, at: p.publishAt }] : []))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const drafts = posts.filter((p) => p.status === "draft");
  const content = [
    { label: "Published", value: live.length, href: "/admin/posts?status=published", note: `${live.filter((p) => p.visibility === "private").length} private` },
    { label: "Scheduled", value: scheduled.length, href: "/admin/posts?status=scheduled", note: scheduled[0] ? `next ${formatDay(scheduled[0].at.toISOString())}` : "" },
    { label: "Drafts", value: drafts.length, href: "/admin/posts?status=drafts", note: drafts[0] ? `latest: ${drafts[0].title || "Untitled"}` : "" },
    { label: "People", value: people.length, href: "/admin/people", note: "may sign in and comment" },
  ];

  return (
    <>
      <PageHeader title="Overview" description="The last 30 days across every post. Your own visits are never counted.">
        <Link href="/admin/stats" className={secondaryButton}>
          Stats
        </Link>
        <form action={createPostAction}>
          <button type="submit" className={primaryButton}>
            New post
          </button>
        </form>
      </PageHeader>

      <StatStrip totals={totals} days={range.days} />

      <Panel title="Views per day" action={<PanelLink href="/admin/stats">Stats →</PanelLink>}>
        <ViewsChart days={daily} />
      </Panel>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Top posts" action={<PanelLink href="/admin/stats">All posts →</PanelLink>} flush>
          {perPost.length === 0 ? (
            <Empty>No views in the last 30 days.</Empty>
          ) : (
            <table className={table}>
              <thead>
                <tr>
                  <th className={th}>Post</th>
                  <th className={`${th} ${num}`}>Views</th>
                  <th className={`${th} ${num} max-sm:hidden`}>Visitors</th>
                  <th className={`${th} ${num}`}>Read to end</th>
                </tr>
              </thead>
              <tbody>
                {perPost.slice(0, 6).map((p) => (
                  <tr key={p.id} className="hover:bg-surface">
                    <td className={`${td} max-w-0 w-full`}>
                      <Link href={`/admin/stats/${p.id}`} className="block truncate no-underline hover:text-accent">
                        {p.title || "Untitled"}
                      </Link>
                    </td>
                    <td className={`${td} ${num}`}>{formatCount(p.views)}</td>
                    <td className={`${td} ${num} max-sm:hidden`}>{formatCount(p.visitors)}</td>
                    <td className={`${td} ${num}`}>{formatShare(p.readToEnd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="Referrers" flush>
          <ReferrerList rows={referrers} />
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title="Recent comments" action={<PanelLink href="/admin/comments">Moderate →</PanelLink>} flush>
          {comments.length === 0 ? (
            <Empty>No comments yet.</Empty>
          ) : (
            <ul className="divide-y divide-border">
              {comments.map((c) => (
                <li key={c.id} className="px-4 py-3 text-sm">
                  <p className="flex flex-wrap items-baseline gap-x-1.5 text-muted">
                    <b className="font-semibold text-fg">{c.authorName}</b>
                    on
                    <Link href={`/writing/${c.postSlug}#comments`} className="min-w-0 truncate text-fg no-underline hover:text-accent">
                      {c.postTitle || "Untitled"}
                    </Link>
                    <span className="ml-auto font-mono text-xs">{formatDate(c.createdAt.toISOString())}</span>
                  </p>
                  <p className="mt-1 line-clamp-2 break-words">{c.body}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Content" action={<PanelLink href="/admin/posts">Posts →</PanelLink>} flush>
          <ul className="divide-y divide-border">
            {content.map((c) => (
              <li key={c.label}>
                <Link href={c.href} className="flex items-baseline gap-3 px-4 py-2.5 text-sm no-underline hover:bg-surface">
                  <span className="w-20 shrink-0">{c.label}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-muted">{c.note}</span>
                  <span className="text-lg font-semibold tabular-nums">{c.value}</span>
                </Link>
              </li>
            ))}
          </ul>
          {scheduled.length > 0 && (
            <div className="border-t border-border px-4 py-3">
              <p className="mb-1.5 font-mono text-[11px] uppercase tracking-wider text-muted">Coming up</p>
              <ul className="grid gap-1 text-sm">
                {scheduled.slice(0, 3).map((p) => (
                  <li key={p.id} className="flex items-center gap-2">
                    <Badge>{formatDay(p.at.toISOString())}</Badge>
                    <Link href={`/admin/posts/${p.id}`} className="min-w-0 truncate no-underline hover:text-accent">
                      {p.title || "Untitled"}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
