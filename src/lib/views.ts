import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db";
import { postViews, posts, viewSalts } from "@/db/schema";
import { readablePost } from "@/lib/posts";
import { appMetrics } from "@/lib/metrics";
import { isOwnTraffic } from "@/lib/own-traffic";
import { hit } from "@/lib/rate-limit";
import { assertOwner } from "@/lib/session";
import type { Viewer } from "@/lib/session";

/**
 * First-party post analytics. A post page sends a `view` beacon when it opens and `engage` beacons
 * (time spent, how far it was read) when it is hidden or left (components/view-beacon.tsx ->
 * api/views). Never recorded: bots, and posts the viewer may not read or that are not live. The owner's
 * own visits are recorded with `own` set (lib/own-traffic.ts) and left out of every stat unless asked.
 * No cookies for readers: unique visitors come from a daily-salted hash (see visitorHash).
 */

/** Cap on one engage beacon, and on a view's total, so a stuck tab cannot skew read times. */
const ENGAGE_BEACON_MAX_MS = 60 * 60 * 1000;
const ENGAGE_TOTAL_MAX_MS = 6 * 60 * 60 * 1000;
/** Engagement for a view is accepted this long after it opened. */
const ENGAGE_WINDOW = sql`interval '6 hours'`;
const VIEWS_PER_IP_HOUR = 120;

// Crawlers, link unfurlers, uptime monitors, scripts, and headless browsers (Lighthouse, Playwright).
const BOT_UA = /bot|crawl|spider|slurp|preview|monitor|headless|lighthouse|python|curl|wget|httpclient|^\s*$/i;

/**
 * The referring site's host without `www.`, or null for no referrer or one that is not a web or app
 * link. Android apps refer as `android-app://com.slack/`, which keeps the package name.
 */
export function referrerHost(referrer: string): string | null {
  let url: URL;
  try {
    url = new URL(referrer);
  } catch {
    return null;
  }
  if (!["http:", "https:", "android-app:"].includes(url.protocol)) return null;
  return url.hostname.replace(/^www\./, "").slice(0, 100) || null;
}

let cachedSalt: { day: string; salt: string } | undefined;

/**
 * sha256 of the day's salt, IP and user agent. The salt is created on the first view of a UTC day and
 * every earlier salt is deleted then, so once a day is over its hashes cannot be recomputed from an
 * IP. Shared through the database so every instance hashes a visitor the same way. Agent requests
 * (lib/agent-requests.ts) use it too.
 */
export async function visitorHash(ip: string, userAgent: string, now: Date): Promise<string> {
  const day = now.toISOString().slice(0, 10);
  if (cachedSalt?.day !== day) {
    const db = getDb();
    await db.insert(viewSalts).values({ day, salt: randomBytes(32).toString("hex") }).onConflictDoNothing();
    const [row] = await db.select().from(viewSalts).where(eq(viewSalts.day, day));
    await db.delete(viewSalts).where(lt(viewSalts.day, day));
    cachedSalt = { day, salt: row.salt };
  }
  return createHash("sha256").update(`${cachedSalt.salt}|${ip}|${userAgent}`).digest("hex").slice(0, 32);
}

/** Records that `viewer` opened the post at `slug`. Returns whether a view was recorded. */
export async function recordView(
  view: { id: string; slug: string; referrer: string },
  viewer: Viewer | null,
  client: { ip: string; userAgent: string; ownerCookie?: boolean },
  now: Date = new Date(),
): Promise<boolean> {
  const ignored = (reason: "bot" | "unreadable" | "rate_limited") => {
    appMetrics().postViewsIgnored.add(1, { reason });
    return false;
  };
  if (BOT_UA.test(client.userAgent)) return ignored("bot");
  // The owner's visits are kept, flagged `own`, so the stats can show them on request.
  const own = await isOwnTraffic({ viewer, ip: client.ip, cookie: client.ownerCookie }, now);
  const post = await readablePost(view.slug, viewer, now);
  if (!post?.live) return ignored("unreadable");
  if (!(await hit(`view:ip:${client.ip}`, VIEWS_PER_IP_HOUR, 3600))) return ignored("rate_limited");
  const rows = await getDb()
    .insert(postViews)
    .values({
      id: view.id,
      postId: post.id,
      viewerKind: viewer ? "reader" : "anonymous",
      userId: viewer?.id ?? null,
      visitor: await visitorHash(client.ip, client.userAgent, now),
      own,
      referrer: referrerHost(view.referrer),
    })
    .onConflictDoNothing()
    .returning({ id: postViews.id });
  // A repeated beacon for the same view id inserts nothing and is not counted again. Metrics skip the owner.
  if (rows.length > 0 && !own) appMetrics().postViews.add(1, { viewer: viewer ? "reader" : "anonymous", visibility: post.visibility });
  return rows.length > 0;
}

/** Adds reading time to a view and raises how far it got. Unknown or old view ids are ignored. */
export async function recordEngagement(engage: { id: string; ms: number; pct: number }) {
  const ms = Math.min(engage.ms, ENGAGE_BEACON_MAX_MS);
  const rows = await getDb()
    .update(postViews)
    .set({
      engagedMs: sql`least(${postViews.engagedMs} + ${ms}, ${ENGAGE_TOTAL_MAX_MS})`,
      readPct: sql`greatest(${postViews.readPct}, ${engage.pct})`,
    })
    .where(and(eq(postViews.id, engage.id), gt(postViews.createdAt, sql`now() - ${ENGAGE_WINDOW}`)))
    .returning({ id: postViews.id });
  if (rows.length > 0) appMetrics().readingTime.add(ms / 1000);
}

/* ---------------------------------- owner --------------------------------- */
// Everything below checks the owner itself (assertOwner throws Unauthorized), so a caller that forgets cannot expose it.

/** Periods the stats pages offer, in days. */
export const STAT_PERIODS = [7, 30, 90] as const;
export type StatPeriod = (typeof STAT_PERIODS)[number];

/** A period of whole UTC days ending today, and the same length just before it (for comparisons). */
export type StatsRange = { days: StatPeriod; since: Date; previousSince: Date; /** Count the owner's own visits too (default: no). */ includeOwn: boolean };

export function statsRange(days: StatPeriod, opts: { now?: Date; includeOwn?: boolean } = {}): StatsRange {
  const now = opts.now ?? new Date();
  const dayMs = 24 * 60 * 60 * 1000;
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (days - 1) * dayMs);
  return { days, since, previousSince: new Date(since.getTime() - days * dayMs), includeOwn: opts.includeOwn ?? false };
}

/** `and not <alias>.own` unless the range includes the owner's visits. For post_views and agent_requests. */
export function ownFilter(range: Pick<StatsRange, "includeOwn">, alias: string): SQL {
  return range.includeOwn ? sql.empty() : sql.raw(`and not ${alias}.own`);
}

/**
 * Visitors are distinct (day, visitor hash) pairs: the hash changes every day by design, so someone
 * reading on three days counts three times. The median read time leaves out views that never reported
 * any (the reader left at once, or the beacon was lost). "Read to end" is reaching 90% of the text.
 */
export type ViewTotals = {
  views: number;
  visitors: number;
  anonymousViews: number;
  /** Distinct signed-in readers. */
  readers: number;
  medianEngagedMs: number | null;
  /** Share of views, 0-1; null without views. */
  readToEnd: number | null;
};

// Aggregates over post_views aliased `v`; one definition for the site, a post, and the per-post table.
const TOTALS = sql.raw(`
  count(*)::int as "views",
  count(distinct (date(v.created_at at time zone 'UTC'), v.visitor))::int as "visitors",
  (count(*) filter (where v.viewer_kind = 'anonymous'))::int as "anonymousViews",
  count(distinct v.user_id)::int as "readers",
  percentile_cont(0.5) within group (order by v.engaged_ms) filter (where v.engaged_ms > 0) as "medianEngagedMs",
  avg((v.read_pct >= 90)::int)::float8 as "readToEnd"`);

const forPost = (postId?: string): SQL => (postId ? sql`and v.post_id = ${postId}` : sql.empty());

/** Totals for the period, plus views and visitors of the period before it. All posts, or one. */
export async function viewTotals(range: StatsRange, postId?: string): Promise<ViewTotals & { previous: { views: number; visitors: number } }> {
  await assertOwner();
  await connection();
  const db = getDb();
  const [current, previous] = await Promise.all([
    db.execute<ViewTotals>(sql`select ${TOTALS} from post_views v where v.created_at >= ${range.since} ${forPost(postId)} ${ownFilter(range, "v")}`),
    db.execute<{ views: number; visitors: number }>(sql`
      select count(*)::int as "views", count(distinct (date(v.created_at at time zone 'UTC'), v.visitor))::int as "visitors"
      from post_views v where v.created_at >= ${range.previousSince} and v.created_at < ${range.since} ${forPost(postId)} ${ownFilter(range, "v")}`),
  ]);
  return { ...current.rows[0], previous: previous.rows[0] };
}

export type DayViews = { day: string; anonymousViews: number; readerViews: number; visitors: number };

/** One entry per UTC day of the period, oldest first, days without views included. */
export async function dailyViews(range: StatsRange, postId?: string): Promise<DayViews[]> {
  await assertOwner();
  await connection();
  const { rows } = await getDb().execute<DayViews>(sql`
    select to_char(d.day, 'YYYY-MM-DD') as "day",
      coalesce(c.anonymous, 0)::int as "anonymousViews", coalesce(c.readers, 0)::int as "readerViews", coalesce(c.visitors, 0)::int as "visitors"
    from generate_series(${range.since}::timestamptz at time zone 'UTC', (now() at time zone 'UTC')::date, interval '1 day') as d(day)
    left join (
      select date(v.created_at at time zone 'UTC') as day,
        count(*) filter (where v.viewer_kind = 'anonymous') as anonymous,
        count(*) filter (where v.viewer_kind = 'reader') as readers,
        count(distinct v.visitor) as visitors
      from post_views v where v.created_at >= ${range.since} ${forPost(postId)} ${ownFilter(range, "v")}
      group by 1
    ) c on c.day = d.day::date
    order by d.day`);
  return rows;
}

const isoTimestamp = (t: SQL) => sql`to_char(${t} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

/** `lastViewAt` is an ISO timestamp: raw queries through Drizzle return timestamps as strings, so the SQL formats them. */
export type PostViewStats = ViewTotals & { id: string; title: string; visibility: "public" | "private"; lastViewAt: string };

/** Every post viewed in the period, most viewed first. */
export async function postViewStats(range: StatsRange): Promise<PostViewStats[]> {
  await assertOwner();
  await connection();
  const { rows } = await getDb().execute<PostViewStats>(sql`
    select p.id, p.title, p.visibility, ${TOTALS}, ${isoTimestamp(sql`max(v.created_at)`)} as "lastViewAt"
    from post_views v join ${posts} p on p.id = v.post_id
    where v.created_at >= ${range.since} ${ownFilter(range, "v")}
    group by p.id
    order by "views" desc, max(v.created_at) desc`);
  return rows;
}

export type ReferrerCount = { referrer: string | null; views: number };

/** Where views came from, most first. `null` is direct (no referrer). */
export async function topReferrers(range: StatsRange, limit: number, postId?: string): Promise<ReferrerCount[]> {
  await assertOwner();
  await connection();
  const { rows } = await getDb().execute<ReferrerCount>(sql`
    select v.referrer, count(*)::int as "views" from post_views v
    where v.created_at >= ${range.since} ${forPost(postId)} ${ownFilter(range, "v")}
    group by v.referrer order by "views" desc, v.referrer limit ${limit}`);
  return rows;
}

export type StatsPost = { id: string; slug: string; title: string; visibility: "public" | "private" };

export async function getStatsPost(id: string): Promise<StatsPost | null> {
  await assertOwner();
  await connection();
  const [p] = await getDb()
    .select({ id: posts.id, slug: posts.slug, title: posts.title, visibility: posts.visibility })
    .from(posts)
    .where(eq(posts.id, id))
    .limit(1);
  return p ?? null;
}

export type PostReader = {
  email: string;
  /** The owner's label from the People list, else the name they signed up with, else "". */
  name: string;
  /** On the post's invite list (private posts). */
  invited: boolean;
  views: number;
  /** ISO timestamp; null for an invite never opened. */
  lastViewAt: string | null;
  /** Furthest point read, 0-100. */
  furthestPct: number;
  engagedMs: number;
};

/**
 * Everyone signed in who opened the post, all time, plus everyone invited to it who has not, so a
 * private post shows who has and has not read it. Most recent reader first, unopened invites last.
 */
export async function postReaders(postId: string, includeOwn = false): Promise<PostReader[]> {
  await assertOwner();
  await connection();
  const { rows } = await getDb().execute<PostReader>(sql`
    with r as (
      select lower(u.email) as email, max(u.name) as name, count(*)::int as views, max(v.created_at) as last_view,
        max(v.read_pct)::int as furthest, sum(v.engaged_ms)::float8 as engaged
      from post_views v join "user" u on u.id = v.user_id
      where v.post_id = ${postId} ${ownFilter({ includeOwn }, "v")}
      group by lower(u.email)
    ), i as (select email from post_invites where post_id = ${postId})
    select coalesce(r.email, i.email) as "email",
      coalesce(nullif(pe.name, ''), r.name, '') as "name",
      (i.email is not null) as "invited",
      coalesce(r.views, 0) as "views", ${isoTimestamp(sql`r.last_view`)} as "lastViewAt",
      coalesce(r.furthest, 0) as "furthestPct", coalesce(r.engaged, 0) as "engagedMs"
    from r full join i on i.email = r.email
    left join people pe on pe.email = coalesce(r.email, i.email)
    order by r.last_view desc nulls last, 1`);
  return rows;
}
