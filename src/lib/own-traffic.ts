import "server-only";
import type { Viewer } from "@/lib/session";

/**
 * Telling the owner's own visits from everyone else's, so the stats can leave them out (and show them
 * on request). A visit is the owner's when either holds:
 *   1. signed in as the owner;
 *   2. the browser carries the owner cookie (set whenever the owner is seen signed in, a year), so
 *      signing out or an expired session does not turn their reading into an anonymous visitor.
 * There is deliberately no rule by IP address: family on the owner's home network are readers too.
 * The cookie says nothing but "hide my own visits"; anyone could set it, and it only hides theirs.
 */

export const OWNER_COOKIE = "bt_own";
const COOKIE_MAX_AGE_S = 365 * 24 * 60 * 60;

/** The Set-Cookie value that marks this browser as the owner's. */
export function ownerCookie(secure: boolean): string {
  return `${OWNER_COOKIE}=1; Max-Age=${COOKIE_MAX_AGE_S}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** Whether the request's Cookie header carries the owner cookie. */
export function hasOwnerCookie(cookieHeader: string | null): boolean {
  return (cookieHeader ?? "").split(";").some((c) => c.trim() === `${OWNER_COOKIE}=1`);
}

/** Whether this visit is the owner's. `cookie` is whether the browser carried the owner cookie. */
export function isOwnTraffic(who: { viewer: Viewer | null; cookie?: boolean }): boolean {
  return !!who.viewer?.isOwner || !!who.cookie;
}
