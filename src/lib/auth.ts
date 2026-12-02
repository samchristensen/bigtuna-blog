import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { magicLink } from "better-auth/plugins";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { magicLinkEmail, sendEmail } from "@/lib/email";
import { isInvitedToAnyPost } from "@/lib/posts";

/** Only the owner and emails invited to at least one post may receive a sign-in link. */
async function mayRequestSignInLink(email: string) {
  const normalized = email.trim().toLowerCase();
  return normalized === process.env.OWNER_EMAIL?.trim().toLowerCase() || (await isInvitedToAnyPost(normalized));
}

/**
 * Owner: email + password (sign-up disabled; account bootstrapped on first boot).
 * Readers: passwordless magic links, only for invited emails. A request for any other address
 * succeeds silently so the form cannot be used to discover who is on a list.
 */
export const auth = betterAuth({
  database: drizzleAdapter(getDb(), { provider: "pg", schema }),
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  rateLimit: { window: 60, max: 60, customRules: { "/sign-in/magic-link": { window: 60, max: 3 } } },
  plugins: [
    magicLink({
      expiresIn: 60 * 15,
      sendMagicLink: async ({ email, url }) => {
        if (await mayRequestSignInLink(email)) await sendEmail(magicLinkEmail(email, url));
      },
    }),
    nextCookies(),
  ],
});
