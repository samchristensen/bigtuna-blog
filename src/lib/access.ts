/**
 * The single rule for who can read a post. Everything that serves post content (pages, listings,
 * images, comments) goes through this, so there is exactly one place to get it wrong.
 */
export type AccessViewer = { email: string; isOwner: boolean } | null;

export type PostStatus = "draft" | "published" | "scheduled";

export type AccessPost = { status: PostStatus; visibility: "public" | "private"; publishAt?: Date | null };

/**
 * Whether a post is out in the world: published, or scheduled with `publishAt` reached. There is no
 * cron; every read evaluates this against `now` (injectable for tests). The SQL twin is `readable()`
 * in posts.ts and the two must agree (public-surfaces.test.ts checks it).
 */
export function isLive(post: AccessPost, now: Date = new Date()): boolean {
  if (post.status === "published") return true;
  return post.status === "scheduled" && post.publishAt != null && post.publishAt.getTime() <= now.getTime();
}

export function canReadPost(post: AccessPost, viewer: AccessViewer, invitedEmails: readonly string[], now: Date = new Date()): boolean {
  if (viewer?.isOwner) return true;
  if (!isLive(post, now)) return false;
  if (post.visibility === "public") return true;
  return viewer !== null && invitedEmails.includes(viewer.email.toLowerCase());
}
