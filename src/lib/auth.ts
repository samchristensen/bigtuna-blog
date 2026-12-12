import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { jwt, magicLink } from "better-auth/plugins";
import { getDb } from "@/db";
import * as schema from "@/db/schema";
import { magicLinkEmail, resetPasswordEmail, sendEmail, verifyEmail } from "@/lib/email";
import { appMetrics } from "@/lib/metrics";
import { clientIp } from "@/lib/rate-limit";
import { mayRequestAccountEmail, mayRequestSignInLink } from "@/lib/sign-in-links";
import { OAUTH_SCOPES } from "@/lib/oauth-scopes";
import { MCP_PRIVATE_PATH, siteOrigin } from "@/lib/site-url";

/**
 * Owner: email + password (account bootstrapped on first boot).
 * Readers: Google or GitHub, which costs nothing per sign-in, or an email and password of their own (sign-up
 * open, but sign-in waits for the emailed verification link). A provider sign-in whose verified email
 * matches an existing account links to it (Better Auth's default implicit linking).
 * Emailed magic links only go to addresses I know, within the caps in sign-in-links.ts; a refused
 * request succeeds silently so the form never reveals who is listed, invited or banned.
 * Signing in grants nothing by itself: private posts still need an invite (canReadPost).
 *
 * Agents: the site is also an OAuth 2.1 authorization server for MCP clients (ChatGPT, Claude, ...).
 * A client identifies itself (a Client ID Metadata Document, or open dynamic registration for clients
 * that only do that), sends the person through /login and /oauth/consent, and gets a JWT access token
 * bound to the `/mcp/private` resource. The token carries the user's id; app/mcp/private/route.ts turns it
 * into a Viewer. /mcp/public needs no token at all.
 */
export const auth = betterAuth({
  database: drizzleAdapter(getDb(), { provider: "pg", schema }),
  // The JWT plugin's own session-token route would mint browser JWTs signed with the access-token key.
  disabledPaths: ["/token"],
  // Anyone may create an account, but not sign in until the address is verified: private posts are granted by
  // email, so an unverified sign-up must never be treated as owning the address it typed.
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
    requireEmailVerification: true,
    autoSignIn: false,
    sendResetPassword: async ({ user, url }, request) => {
      if (await mayRequestAccountEmail(user.email, request?.headers ? clientIp(request.headers) : "unknown", "reset")) {
        await sendEmail(resetPasswordEmail(user.email, url));
      }
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }, request) => {
      if (await mayRequestAccountEmail(user.email, request?.headers ? clientIp(request.headers) : "unknown", "verify")) {
        await sendEmail(verifyEmail(user.email, url));
      }
    },
  },
  // `next dev` only: sign-ins from localhost on any port and through the exe.dev proxy
  // (https://<vm>.exe.xyz:3100), whatever BETTER_AUTH_URL says. Production trusts its own origin only.
  ...(process.env.NODE_ENV === "development" && {
    trustedOrigins: ["http://localhost:*", "http://127.0.0.1:*", "https://*.exe.xyz:*", "https://*.exe.xyz"],
  }),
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
        const allowed = await mayRequestSignInLink(email, headers ? clientIp(headers) : "unknown");
        appMetrics().signInLinks.add(1, { outcome: allowed ? "sent" : "refused" });
        if (allowed) await sendEmail(magicLinkEmail(email, url));
      },
    }),
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      loginPage: "/login",
      consentPage: "/oauth/consent",
      resource: `${siteOrigin()}${MCP_PRIVATE_PATH}`,
      scopes: OAUTH_SCOPES,
      // No client skips consent (each registered itself, so its name proves nothing). A person's approval
      // of one app is remembered until they disconnect it (lib/connections.ts).
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: "infer",
      // No overlap window: a replayed refresh token revokes the family instead of minting a copy.
      refreshTokenReuseInterval: 0,
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
    nextCookies(),
  ],
});
