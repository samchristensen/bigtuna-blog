import type { Post } from "@/content/types";

/**
 * What to read after `current`: posts sharing the most tags first, then the newest. Leaves out the
 * post itself and `exclude` (its series parts, which the series box already lists). `posts` must
 * already be filtered by the read rule (listVisiblePosts) and sorted newest first.
 */
export function relatedPosts(current: { slug: string; tags: string[] }, posts: Post[], limit: number, exclude: string[] = []): Post[] {
  const skip = new Set([current.slug, ...exclude]);
  const tags = new Set(current.tags);
  return posts
    .filter((p) => !skip.has(p.slug))
    .map((p, newest) => ({ p, newest, shared: p.tags.filter((t) => tags.has(t)).length }))
    .sort((a, b) => b.shared - a.shared || a.newest - b.newest)
    .slice(0, limit)
    .map(({ p }) => p);
}
