import "server-only";
import { lt, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { rateLimits } from "@/db/schema";

/**
 * Fixed-window counter in Postgres, so every app instance (including the old container during a
 * deploy) shares one count. Records one hit for `key` and returns whether it is within `limit` hits per
 * `windowSeconds`. One atomic upsert per call.
 */
export async function hit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  const db = getDb();
  const window = sql`make_interval(secs => ${windowSeconds})`;
  const [row] = await db
    .insert(rateLimits)
    .values({ key, windowStart: sql`now()`, count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${rateLimits.windowStart} <= now() - ${window} then 1 else ${rateLimits.count} + 1 end`,
        windowStart: sql`case when ${rateLimits.windowStart} <= now() - ${window} then now() else ${rateLimits.windowStart} end`,
      },
    })
    .returning({ count: rateLimits.count });
  // Expired counters are useless; sweep them now and then instead of on every hit.
  if (Math.random() < 0.01) await db.delete(rateLimits).where(lt(rateLimits.windowStart, sql`now() - interval '2 days'`));
  return row.count <= limit;
}

/** Client IP as seen by the edge proxy (the proxy sets X-Forwarded-For; the first entry is the client). */
export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";
}
