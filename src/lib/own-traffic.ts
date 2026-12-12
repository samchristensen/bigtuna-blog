import "server-only";
import { createHmac } from "node:crypto";
import { eq, lt, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { ownerNetworks } from "@/db/schema";
import type { Viewer } from "@/lib/session";

/**
 * Telling the owner's own visits from everyone else's, so the stats can leave them out (and show them
 * on request). A visit is the owner's when any of these holds:
 *   1. signed in as the owner;
 *   2. the browser carries the owner cookie (set whenever the owner is seen signed in, a year), so
 *      signing out or an expired session does not turn their reading into an anonymous visitor;
 *   3. it comes from a network the owner was seen on while signed in within the last 30 days (a keyed
 *      hash of the IP in owner_networks, never the IP), which catches a private window or a second
 *      browser at home. Someone sharing that network is counted as the owner too: the cost of this rule.
 * The cookie says nothing but "hide my own visits"; anyone could set it, and it only hides theirs.
 */

export const OWNER_COOKIE = "bt_own";
const COOKIE_MAX_AGE_S = 365 * 24 * 60 * 60;
const NETWORK_TTL = sql`interval '30 days'`;

/** Keyed so a leaked table cannot be checked against a list of IPs. */
export function networkHash(ip: string): string {
  return createHmac("sha256", process.env.BETTER_AUTH_SECRET ?? "own-traffic").update(`network|${ip}`).digest("hex").slice(0, 32);
}

/** The Set-Cookie value that marks this browser as the owner's. */
export function ownerCookie(secure: boolean): string {
  return `${OWNER_COOKIE}=1; Max-Age=${COOKIE_MAX_AGE_S}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** Whether the request's Cookie header carries the owner cookie. */
export function hasOwnerCookie(cookieHeader: string | null): boolean {
  return (cookieHeader ?? "").split(";").some((c) => c.trim() === `${OWNER_COOKIE}=1`);
}

/** Notes that the owner was just seen on `ip`, and forgets networks not seen for 30 days. */
export async function rememberOwnerNetwork(ip: string, now: Date = new Date()): Promise<void> {
  if (ip === "unknown") return;
  const db = getDb();
  await db
    .insert(ownerNetworks)
    .values({ hash: networkHash(ip), lastSeen: now })
    .onConflictDoUpdate({ target: ownerNetworks.hash, set: { lastSeen: now } });
  await db.delete(ownerNetworks).where(lt(ownerNetworks.lastSeen, sql`${now}::timestamptz - ${NETWORK_TTL}`));
}

async function isOwnerNetwork(ip: string, now: Date): Promise<boolean> {
  if (ip === "unknown") return false;
  const [row] = await getDb()
    .select({ hash: ownerNetworks.hash })
    .from(ownerNetworks)
    .where(sql`${ownerNetworks.hash} = ${networkHash(ip)} and ${ownerNetworks.lastSeen} > ${now}::timestamptz - ${NETWORK_TTL}`)
    .limit(1);
  return !!row;
}

/**
 * Whether this visit is the owner's, and, when the owner is signed in, remembers the network. `cookie`
 * is whether the browser carried the owner cookie.
 */
export async function isOwnTraffic(
  who: { viewer: Viewer | null; ip: string; cookie?: boolean },
  now: Date = new Date(),
): Promise<boolean> {
  if (who.viewer?.isOwner) {
    await rememberOwnerNetwork(who.ip, now);
    return true;
  }
  return !!who.cookie || (await isOwnerNetwork(who.ip, now));
}

/** For tests and admin tooling: forget every remembered network. */
export async function forgetOwnerNetwork(ip: string): Promise<void> {
  await getDb().delete(ownerNetworks).where(eq(ownerNetworks.hash, networkHash(ip)));
}
