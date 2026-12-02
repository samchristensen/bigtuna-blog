import type { Post } from "./types";

/** Fixtures for local development only. Never shipped to production (see lib/posts.ts). */
export const demoPosts: Post[] = [
  { slug: "building-bigtuna-dev", title: "Building bigtuna.dev: a blog that feels like home", description: "Why I wrote my own blog engine instead of using Ghost, and what a Confluence-style editor costs to build.", date: "2026-11-24", tags: ["engineering", "nextjs"], visibility: "public", minutes: 8, project: { repo: "https://github.com/example/bigtuna", stack: ["Next.js", "Postgres", "Tiptap", "Railway"] } },
  { slug: "the-year-i-almost-quit", title: "The year I almost quit engineering", description: "Written for friends and family.", date: "2026-11-17", tags: ["life"], visibility: "private", minutes: 12 },
  { slug: "playoff-brackets", title: "Why every playoff bracket I fill out is wrong", description: "A statistically unserious defense of my worst predictions.", date: "2026-11-09", tags: ["sports"], visibility: "public", minutes: 4 },
  { slug: "tunadb", title: "tunadb: a tiny key-value store in Rust", description: "A weekend build that taught me more about fsync than any book did.", date: "2026-10-28", tags: ["engineering"], visibility: "public", minutes: 11, project: { stack: ["Rust"] } },
  { slug: "boring-infrastructure", title: "Notes on writing boring infrastructure", description: "Boring is a feature. Here is how I decide when to be clever.", date: "2026-10-03", tags: ["engineering"], visibility: "public", minutes: 6 },
  { slug: "fantasy-dashboard", title: "A dashboard for my fantasy league", description: "Pulling league data into a page that settles arguments.", date: "2026-09-12", tags: ["sports", "engineering"], visibility: "public", minutes: 7, project: { stack: ["Next.js"] } },
  { slug: "three-hour-baseball", title: "In defense of the three-hour baseball game", description: "Pace of play is a feature, not a bug. Fight me.", date: "2026-08-02", tags: ["sports"], visibility: "public", minutes: 5 },
  { slug: "running-postgres", title: "What I learned running my own Postgres", description: "Backups, vacuum, and the day I forgot about both.", date: "2026-06-14", tags: ["engineering"], visibility: "public", minutes: 9 },
  { slug: "gas-station-burrito", title: "My favorite meal of the year was a gas-station burrito", description: "Context matters. It was 1 a.m. in Nebraska.", date: "2025-12-20", tags: ["life"], visibility: "public", minutes: 3 },
  { slug: "wins-document", title: "Why I keep a \"wins\" document", description: "The cheapest career tool I know.", date: "2025-03-08", tags: ["life", "engineering"], visibility: "public", minutes: 4 },
];
