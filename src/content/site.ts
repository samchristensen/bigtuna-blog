export const email = "hi@bigtuna.dev";
export const siteTitle = "bigtuna.dev";
export const siteDescription = "Sam's corner of the internet: projects, ideas, and whatever else is on my mind.";

/** The one-line site copy edited at /admin/site, and what it says until it is edited (also the column defaults). */
export const SITE_LINES = {
  greeting: "Hey, I'm Sam.",
  aboutCardTitle: "Want to know who's behind the tuna?",
  footerTagline: "I bet you're sick of tuna, right?",
} as const;
export const SITE_LINE_MAX = 120;

/** Feed discovery links. Pages that set their own `alternates` must repeat them (child metadata replaces the parent's). */
export const feedAlternates = { "application/rss+xml": "/feed.xml", "application/feed+json": "/feed.json" };

/** The first post, on why I write; every other post ends with a quiet link to it. */
export const WHY_POST_SLUG = "why-am-i-doing-this";

/** Comment limits, shared by the server (lib/comments.ts) and the comment form. */
export const COMMENT_MAX_CHARS = 2000;
export const COMMENT_NAME_MAX_CHARS = 60;
