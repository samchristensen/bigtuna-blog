import { demoPosts } from "@/content/demo-posts";
import type { Post } from "@/content/types";

/**
 * Phase 1: no database yet. Production serves an empty list (no fake posts on the live site);
 * development shows fixtures so the UI can be built against realistic data.
 * Phase 2 replaces this with a Postgres query that applies the visibility rules.
 */
export async function getPosts(): Promise<Post[]> {
  const posts = process.env.NODE_ENV === "production" ? [] : demoPosts;
  // Private posts are never listed until phase 3 adds viewer-aware access checks.
  return posts.filter((p) => p.visibility === "public").sort((a, b) => b.date.localeCompare(a.date));
}
