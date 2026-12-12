import "server-only";
import { maySignIn } from "@/lib/people";
import { hit } from "@/lib/rate-limit";

/**
 * Every sign-in email costs money, so a request must clear all of these before one is sent. Counters
 * live in Postgres (lib/rate-limit.ts), so they hold across instances and restarts.
 */
export const LINK_LIMITS = {
  /** Requests from one IP. */
  ipPerHour: 20,
  /** A repeat request this soon after the last one is a double submit or a retry: no second email. */
  repeatSeconds: 60,
  /** Links to one address. */
  perAddressPerDay: 2,
} as const;

const HOUR = 3_600;
const DAY = 86_400;

/**
 * Whether to send a verification or password-reset email. Anyone may ask, so the caps are what bound the
 * cost: per IP, per address and kind, and a few a day to one address. A refusal is silent.
 */
export async function mayRequestAccountEmail(email: string, ip: string, kind: "verify" | "reset"): Promise<boolean> {
  const address = email.trim().toLowerCase();
  if (!(await hit(`acct:ip:${ip}`, LINK_LIMITS.ipPerHour, HOUR))) return false;
  if (!(await hit(`acct:${kind}:repeat:${address}`, 1, LINK_LIMITS.repeatSeconds))) return false;
  return hit(`acct:${kind}:day:${address}`, 3, DAY);
}

/**
 * Whether to email a sign-in link to `email`. Links only go to addresses I know (maySignIn); everyone
 * else signs in with Google or GitHub, which sends no email. A refusal is silent, so the form tells
 * every visitor the same thing and never reveals who is listed, invited or banned.
 */
export async function mayRequestSignInLink(email: string, ip: string): Promise<boolean> {
  if (!(await maySignIn(email))) return false;
  const address = email.trim().toLowerCase();
  if (!(await hit(`link:ip:${ip}`, LINK_LIMITS.ipPerHour, HOUR))) return false;
  if (!(await hit(`link:repeat:${address}`, 1, LINK_LIMITS.repeatSeconds))) return false;
  return hit(`link:day:${address}`, LINK_LIMITS.perAddressPerDay, DAY);
}
