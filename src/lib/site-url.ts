/** The canonical origin (no trailing slash). Feeds, sitemap and absolute links are built from it. */
export function siteOrigin() {
  return (process.env.BETTER_AUTH_URL?.trim() || "https://blog.bigtuna.dev").replace(/\/+$/, "");
}

/** MCP without sign-in: public posts only (app/mcp/public). */
export const MCP_PUBLIC_PATH = "/mcp/public";
/** MCP behind OAuth: the account's read rule, plus the owner's drafting tools (app/mcp/private). */
export const MCP_PRIVATE_PATH = "/mcp/private";
