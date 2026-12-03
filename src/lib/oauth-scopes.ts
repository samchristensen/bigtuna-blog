/**
 * Scopes an agent (an MCP client signed in through OAuth, see lib/auth.ts and app/mcp) can ask for.
 * Pure: the consent page (client) and the MCP server share it.
 *
 * Reading needs no scope: a token reads exactly what its user may read (canReadPost). `posts:write`
 * lets the owner's agent create and edit drafts; the consent page never grants it to anyone else, and
 * the MCP tools check `isOwner` as well.
 */
export const WRITE_SCOPE = "posts:write";

export const OAUTH_SCOPES = ["openid", "profile", "email", "offline_access", WRITE_SCOPE];

/** What each scope means, in the words the consent page shows. */
export const SCOPE_LABELS: Record<string, string> = {
  openid: "Know who you are on bigtuna.dev",
  profile: "See your name",
  email: "See your email address",
  offline_access: "Stay connected without asking you to sign in again",
  [WRITE_SCOPE]: "Create and edit your drafts, and publish a draft you have reviewed in the admin",
};
