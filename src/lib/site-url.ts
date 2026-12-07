/** The canonical origin (no trailing slash). Feeds, sitemap and absolute links are built from it. */
export function siteOrigin() {
  return (process.env.BETTER_AUTH_URL?.trim() || "https://blog.bigtuna.dev").replace(/\/+$/, "");
}
