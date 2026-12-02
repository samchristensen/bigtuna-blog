import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { postViews, viewSalts } from "@/db/schema";
import { readablePost } from "@/lib/posts";
import { hit } from "@/lib/rate-limit";
import type { Viewer } from "@/lib/session";

/**
 * First-party post analytics. A post page sends a `view` beacon when it opens and `engage` beacons
 * (time spent, how far it was read) when it is hidden or left (components/view-beacon.tsx ->
 * api/views). Never recorded: the owner, bots, and posts the viewer may not read or that are not live.
 * No cookies: unique visitors come from a daily-salted hash (see visitorHash).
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
 * IP. Shared through the database so every instance hashes a visitor the same way.
 */
async function visitorHash(ip: string, userAgent: string, now: Date): Promise<string> {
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
  client: { ip: string; userAgent: string },
  now: Date = new Date(),
): Promise<boolean> {
  if (viewer?.isOwner || BOT_UA.test(client.userAgent)) return false;
  const post = await readablePost(view.slug, viewer, now);
  if (!post?.live) return false;
  if (!(await hit(`view:ip:${client.ip}`, VIEWS_PER_IP_HOUR, 3600))) return false;
  const rows = await getDb()
    .insert(postViews)
    .values({
      id: view.id,
      postId: post.id,
      viewerKind: viewer ? "reader" : "anonymous",
      userId: viewer?.id ?? null,
      visitor: await visitorHash(client.ip, client.userAgent, now),
      referrer: referrerHost(view.referrer),
    })
    .onConflictDoNothing()
    .returning({ id: postViews.id });
  return rows.length > 0;
}

/** Adds reading time to a view and raises how far it got. Unknown or old view ids are ignored. */
export async function recordEngagement(engage: { id: string; ms: number; pct: number }) {
  const ms = Math.min(engage.ms, ENGAGE_BEACON_MAX_MS);
  await getDb()
    .update(postViews)
    .set({
      engagedMs: sql`least(${postViews.engagedMs} + ${ms}, ${ENGAGE_TOTAL_MAX_MS})`,
      readPct: sql`greatest(${postViews.readPct}, ${engage.pct})`,
    })
    .where(and(eq(postViews.id, engage.id), gt(postViews.createdAt, sql`now() - ${ENGAGE_WINDOW}`)));
}
