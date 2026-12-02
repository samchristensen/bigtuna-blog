import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { magicLink } from "better-auth/plugins";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { isOwnerEmail } from "@/lib/owner";
import { maySignIn } from "@/lib/people";
import { magicLinkEmail, sendEmail } from "@/lib/email";
import { clientIp, hit } from "@/lib/rate-limit";

/** Per-address and per-IP caps on sign-in emails, on top of Better Auth's own per-IP limit (3/min). */
const LINKS_PER_EMAIL_PER_HOUR = 5;
const LINKS_PER_IP_PER_HOUR = 20;

/**
 * Sign-in links go only to the owner, people on the People list, and addresses invited to a private
 * post (see maySignIn), within the rate limits. Signing in grants nothing by itself: commenting needs
 * the People list and private posts still need an invite (canReadPost).
 */
async function mayRequestSignInLink(email: string, headers: Headers | undefined) {
  const normalized = email.trim().toLowerCase();
  if (isOwnerEmail(normalized)) return hit(`link:email:${normalized}`, LINKS_PER_EMAIL_PER_HOUR, 3600);
  if (!(await maySignIn(normalized))) return false;
  const ipOk = await hit(`link:ip:${headers ? clientIp(headers) : "unknown"}`, LINKS_PER_IP_PER_HOUR, 3600);
  const emailOk = await hit(`link:email:${normalized}`, LINKS_PER_EMAIL_PER_HOUR, 3600);
  return ipOk && emailOk;
}

/**
 * Owner: email + password (sign-up disabled; account bootstrapped on first boot).
 * Readers: passwordless magic links for known addresses. A refused request (unknown, banned or over
 * a limit) succeeds silently so the form never reveals who is banned, listed or invited.
 */
export const auth = betterAuth({
  database: drizzleAdapter(getDb(), { provider: "pg", schema }),
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  rateLimit: { window: 60, max: 60, customRules: { "/sign-in/magic-link": { window: 60, max: 3 } } },
  plugins: [
    magicLink({
      expiresIn: 60 * 15,
      sendMagicLink: async ({ email, url }, ctx) => {
        if (await mayRequestSignInLink(email, ctx?.request?.headers ?? ctx?.headers)) await sendEmail(magicLinkEmail(email, url));
      },
    }),
    nextCookies(),
  ],
});
