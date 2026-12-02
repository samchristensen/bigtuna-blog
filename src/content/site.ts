export const email = "hi@bigtuna.dev";
export const siteTitle = "bigtuna.dev";
export const siteDescription = "Sam's corner of the internet: projects, ideas, and whatever else is on my mind.";

/** Feed discovery link. Pages that set their own `alternates` must repeat it (child metadata replaces the parent's). */
export const rssAlternate = { "application/rss+xml": "/feed.xml" };

/** Comment limits, shared by the server (lib/comments.ts) and the comment form. */
export const COMMENT_MAX_CHARS = 2000;
export const COMMENT_NAME_MAX_CHARS = 60;
