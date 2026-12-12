import Link from "next/link";
import type { AgentTotals } from "@/lib/agent-requests";
import { formatCount, formatDay, formatDuration, formatShare } from "@/lib/format";
import { siteOrigin } from "@/lib/site-url";
import { STAT_PERIODS, type DayViews, type ReferrerCount, type StatPeriod, type ViewTotals } from "@/lib/views";
import { createPostAction } from "../actions";
import { primaryButton } from "../classes";

/* Building blocks of the admin dashboard pages. Same tokens as the site, denser and boxier. */

const quietLink = "text-xs text-muted no-underline hover:text-fg";

export const table = "w-full border-collapse text-sm [&_tbody_tr:last-child>td]:border-b-0";
export const th = "whitespace-nowrap border-b border-border px-4 py-2 text-left font-mono text-[11px] font-normal uppercase tracking-wider text-muted";
export const td = "border-b border-border px-4 py-2.5 align-middle";
export const num = "whitespace-nowrap text-right tabular-nums";

export function Loading() {
  return <p className="py-10 text-sm text-muted">Loading…</p>;
}

/** Creates a draft and opens it in the editor. */
export function NewPostButton({ className = "", children = "New post" }: { className?: string; children?: React.ReactNode }) {
  return (
    <form action={createPostAction}>
      <button type="submit" className={`${primaryButton} ${className}`}>
        {children}
      </button>
    </form>
  );
}

export function PageHeader({ title, description, children }: { title: React.ReactNode; description?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-border pb-5">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold leading-tight tracking-tight [overflow-wrap:anywhere]">{title}</h1>
        {description && <p className="mt-1.5 text-sm text-muted">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

/** A bordered box with a title bar. `flush` drops the padding for tables and lists that run edge to edge. */
export function Panel({
  title,
  action,
  flush = false,
  className = "",
  children,
}: {
  title: React.ReactNode;
  action?: React.ReactNode;
  flush?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={`min-w-0 overflow-hidden rounded-xl border border-border ${className}`}>
      <div className="flex items-center justify-between gap-3 border-b border-border bg-surface px-4 py-2.5">
        <h2 className="text-[13px] font-semibold">{title}</h2>
        {action}
      </div>
      <div className={flush ? "overflow-x-auto" : "p-4"}>{children}</div>
    </section>
  );
}

export function PanelLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={quietLink}>
      {children}
    </Link>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-8 text-center text-sm text-muted">{children}</p>;
}

function Stat({ label, value, sub, hint }: { label: string; value: string; sub?: React.ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-border px-4 py-3.5" title={hint}>
      <p className="truncate font-mono text-[11px] uppercase tracking-wider text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      {sub && <p className="mt-0.5 truncate text-xs text-muted">{sub}</p>}
    </div>
  );
}

/** Change against the previous period of the same length. */
function Delta({ current, previous, days }: { current: number; previous: number; days: number }) {
  if (previous === 0) return <>{current > 0 ? `none in prior ${days}d` : "–"}</>;
  const change = Math.round(((current - previous) / previous) * 100);
  if (change === 0) return <>same as prior {days}d</>;
  return (
    <>
      <span className={change > 0 ? "text-fg" : "text-accent"}>
        {change > 0 ? "↑" : "↓"} {Math.abs(change)}%
      </span>{" "}
      vs. prior {days}d
    </>
  );
}

/** Assistants over MCP (lib/agent-requests.ts): agents, tool calls, requests, signed-in readers. */
export function AgentStrip({ totals, days }: { totals: AgentTotals; days: StatPeriod }) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat
        label="Agents"
        value={formatCount(totals.agents)}
        sub={<Delta current={totals.agents} previous={totals.previousAgents} days={days} />}
        hint="Unique per day, like visitors: one assistant on one machine on one day"
      />
      <Stat label="Tool calls" value={formatCount(totals.toolCalls)} sub="searches and reads" />
      <Stat label="Requests" value={formatCount(totals.requests)} sub="every MCP request" />
      <Stat label="Signed in" value={formatCount(totals.readers)} sub="readers on /mcp/private" />
    </div>
  );
}

/** The five headline numbers: views, visitors, anonymous share, median read time, read to the end. */
export function StatStrip({ totals, days }: { totals: ViewTotals & { previous: { views: number; visitors: number } }; days: StatPeriod }) {
  const { views, visitors, anonymousViews, readers, medianEngagedMs, readToEnd, previous } = totals;
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Stat label="Views" value={formatCount(views)} sub={<Delta current={views} previous={previous.views} days={days} />} hint="Post page loads" />
      <Stat
        label="Visitors"
        value={formatCount(visitors)}
        sub={<Delta current={visitors} previous={previous.visitors} days={days} />}
        hint="Unique per day: the same browser on two days counts twice"
      />
      <Stat
        label="Anonymous"
        value={formatShare(views ? anonymousViews / views : null)}
        sub={`${formatCount(readers)} signed-in ${readers === 1 ? "reader" : "readers"}`}
        hint="Share of views by people who were not signed in"
      />
      <Stat label="Median read" value={formatDuration(medianEngagedMs)} sub="visible and active" hint="Of views that reported any reading time" />
      <Stat label="Read to end" value={formatShare(readToEnd)} sub="reached 90% of the text" />
    </div>
  );
}

/** `?own=1` asks for the owner's own visits to be counted too. */
export function parseOwn(own: string | string[] | undefined): boolean {
  return own === "1";
}

/** The stats pages' URL for a period, keeping the "include my visits" choice. */
function statsHref(basePath: string, days: StatPeriod, includeOwn: boolean) {
  return `${basePath}?days=${days}${includeOwn ? "&own=1" : ""}`;
}

export function PeriodTabs({ current, basePath, includeOwn = false }: { current: StatPeriod; basePath: string; includeOwn?: boolean }) {
  return (
    <nav aria-label="Period" className="inline-grid grid-flow-col overflow-hidden rounded-lg border border-border text-sm">
      {STAT_PERIODS.map((p) => (
        <Link
          key={p}
          href={statsHref(basePath, p, includeOwn)}
          aria-current={p === current ? "page" : undefined}
          className="border-l border-border px-3 py-1.5 font-mono text-[13px] text-muted no-underline first:border-l-0 hover:text-fg aria-[current=page]:bg-fg aria-[current=page]:text-bg"
        >
          {p}d
        </Link>
      ))}
    </nav>
  );
}

/** Switches between leaving out and counting the owner's own visits. */
export function OwnToggle({ days, basePath, includeOwn }: { days: StatPeriod; basePath: string; includeOwn: boolean }) {
  return (
    <Link
      href={statsHref(basePath, days, !includeOwn)}
      role="switch"
      aria-checked={includeOwn}
      title="Your own visits (signed in, this browser, or a network you were recently signed in from) are recorded but left out by default"
      className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-[13px] text-muted no-underline hover:text-fg"
    >
      <span aria-hidden className={`size-2 rounded-full ${includeOwn ? "bg-accent" : "border border-muted"}`} />
      {includeOwn ? "Including my visits" : "My visits hidden"}
    </Link>
  );
}

/** The period from `?days=`, 30 when it is missing or not one we offer. */
export function parsePeriod(days: string | string[] | undefined): StatPeriod {
  const n = Number(days);
  return STAT_PERIODS.find((p) => p === n) ?? 30;
}

/** 2, 4 or 10 times a power of ten, at least `n`: a round, even top for the chart's scale (its half is a whole number). */
function niceMax(n: number) {
  const pow = 10 ** Math.floor(Math.log10(Math.max(n, 1)));
  return [2, 4, 10].map((m) => m * pow).find((v) => v >= n) ?? 10 * pow;
}

/** Stacked bars per day: anonymous views (accent) under signed-in ones. Hover a day for its numbers. */
export function ViewsChart({ days }: { days: DayViews[] }) {
  const top = niceMax(Math.max(...days.map((d) => d.anonymousViews + d.readerViews), 4));
  const total = days.reduce((s, d) => s + d.anonymousViews + d.readerViews, 0);
  const H = 100;
  const step = 10;
  const bar = days.length > 45 ? 8 : 7;
  const first = days[0]?.day;
  const last = days.at(-1)?.day;
  return (
    <figure>
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
        <div className="flex h-44 flex-col justify-between py-px text-right font-mono text-[11px] leading-none text-muted" aria-hidden>
          <span>{formatCount(top)}</span>
          <span>{formatCount(top / 2)}</span>
          <span>0</span>
        </div>
        <div className="relative h-44">
          <div className="absolute inset-0 flex flex-col justify-between" aria-hidden>
            <span className="border-t border-dashed border-border" />
            <span className="border-t border-dashed border-border" />
            <span className="border-t border-border" />
          </div>
          <svg
            viewBox={`0 0 ${days.length * step} ${H}`}
            preserveAspectRatio="none"
            className="relative size-full"
            role="img"
            aria-label={`${formatCount(total)} views from ${first ? formatDay(first) : ""} to ${last ? formatDay(last) : ""}`}
          >
            {days.map((d, i) => {
              const a = (d.anonymousViews / top) * H;
              const r = (d.readerViews / top) * H;
              const x = i * step + (step - bar) / 2;
              return (
                <g key={d.day} className="group">
                  <title>{`${formatDay(d.day)}: ${d.anonymousViews + d.readerViews} views (${d.anonymousViews} anonymous, ${d.readerViews} signed in), ${d.visitors} visitors`}</title>
                  <rect x={i * step} y={0} width={step} height={H} className="fill-transparent group-hover:fill-surface" />
                  <rect x={x} y={H - a} width={bar} height={a} className="fill-accent" />
                  <rect x={x} y={H - a - r} width={bar} height={r} className="fill-muted" />
                </g>
              );
            })}
          </svg>
        </div>
        <span />
        <div className="mt-2 flex justify-between font-mono text-[11px] text-muted">
          <span>{first && formatDay(first)}</span>
          <span>{last && formatDay(last)}</span>
        </div>
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <i className="inline-block size-2.5 rounded-sm bg-accent" aria-hidden /> Anonymous
        </span>
        <span className="flex items-center gap-1.5">
          <i className="inline-block size-2.5 rounded-sm bg-muted" aria-hidden /> Signed in
        </span>
      </figcaption>
    </figure>
  );
}

/** Referrer hosts with a bar for their share. This site's own host is in-site navigation. */
export function ReferrerList({ rows }: { rows: ReferrerCount[] }) {
  const ownHost = new URL(siteOrigin()).hostname.replace(/^www\./, "");
  if (rows.length === 0) return <Empty>No views in this period.</Empty>;
  const max = Math.max(...rows.map((r) => r.views));
  return (
    <ul className="divide-y divide-border text-sm">
      {rows.map((r) => (
        <li key={r.referrer ?? ""} className="relative flex items-center justify-between gap-3 px-4 py-2">
          <span className="absolute inset-y-1 left-1 rounded-sm bg-accent-soft" style={{ width: `calc(${(r.views / max) * 100}% - 0.5rem)` }} aria-hidden />
          <span className="relative min-w-0 truncate">
            {r.referrer === null ? <span className="text-muted">Direct</span> : r.referrer === ownHost ? <span className="text-muted">Within the site</span> : r.referrer}
          </span>
          <span className="relative tabular-nums">{formatCount(r.views)}</span>
        </li>
      ))}
    </ul>
  );
}
