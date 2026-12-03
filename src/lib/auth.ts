import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { magicLink } from "better-auth/plugins";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { magicLinkEmail, sendEmail } from "@/lib/email";
import { clientIp } from "@/lib/rate-limit";
import { mayRequestSignInLink } from "@/lib/sign-in-links";

/**
 * Owner: email + password (sign-up disabled; account bootstrapped on first boot).
 * Readers: Google or GitHub, which costs nothing per sign-in. A provider sign-in whose verified email
 * matches an existing account links to it (Better Auth's default implicit linking).
 * Emailed magic links only go to addresses I know, within the caps in sign-in-links.ts; a refused
 * request succeeds silently so the form never reveals who is listed, invited or banned.
 * Signing in grants nothing by itself: private posts still need an invite (canReadPost).
 */
export const auth = betterAuth({
  database: drizzleAdapter(getDb(), { provider: "pg", schema }),
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  // Always on. Without the credentials Better Auth logs a warning at startup and the button fails at the provider.
  socialProviders: {
    google: { clientId: process.env.GOOGLE_CLIENT_ID ?? "", clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "", prompt: "select_account" },
    github: { clientId: process.env.GITHUB_CLIENT_ID ?? "", clientSecret: process.env.GITHUB_CLIENT_SECRET ?? "" },
  },
  // The site never calls Google or GitHub with these tokens, but they are encrypted (with BETTER_AUTH_SECRET) so a
  // database dump or backup does not hand out access to readers' accounts there.
  account: { encryptOAuthTokens: true },
  rateLimit: { window: 60, max: 60, customRules: { "/sign-in/magic-link": { window: 60, max: 3 } } },
  plugins: [
    magicLink({
      expiresIn: 60 * 15,
      sendMagicLink: async ({ email, url }, ctx) => {
        const headers = ctx?.request?.headers ?? ctx?.headers;
        if (await mayRequestSignInLink(email, headers ? clientIp(headers) : "unknown")) await sendEmail(magicLinkEmail(email, url));
      },
    }),
    nextCookies(),
  ],
});
