/**
 * The single rule for who can read a post. Everything that serves post content (pages, listings,
 * images) goes through this, so there is exactly one place to get it wrong.
 */
export type AccessViewer = { email: string; isOwner: boolean } | null;

export type AccessPost = { status: "draft" | "published"; visibility: "public" | "private" };

export function canReadPost(post: AccessPost, viewer: AccessViewer, invitedEmails: readonly string[]): boolean {
  if (viewer?.isOwner) return true;
  if (post.status !== "published") return false;
  if (post.visibility === "public") return true;
  return viewer !== null && invitedEmails.includes(viewer.email.toLowerCase());
}
