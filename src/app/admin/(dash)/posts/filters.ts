import { isLive } from "@/lib/access";
import type { AdminPostSummary } from "@/lib/posts";

/* The post status filters of /admin/posts. The Overview counts with the same rules, so its numbers match the lists they link to. */

export type PostFilterKey = "all" | "published" | "scheduled" | "drafts" | "private";
type PostFilter = { key: PostFilterKey; label: string; match: (p: AdminPostSummary) => boolean };

export const postFilters: readonly PostFilter[] = [
  { key: "all", label: "All", match: () => true },
  { key: "published", label: "Published", match: (p) => isLive(p) },
  { key: "scheduled", label: "Scheduled", match: (p) => p.status === "scheduled" && !isLive(p) },
  { key: "drafts", label: "Drafts", match: (p) => p.status === "draft" },
  { key: "private", label: "Private", match: (p) => p.visibility === "private" },
];

/** The filter for `?status=`; "all" when it is missing or unknown. */
export function postFilter(status: string | string[] | undefined): PostFilter {
  return postFilters.find((f) => f.key === status) ?? postFilters[0];
}

export function postsHref(key: PostFilterKey): string {
  return key === "all" ? "/admin/posts" : `/admin/posts?status=${key}`;
}
