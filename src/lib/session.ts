import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "./auth";
import { isOwnerEmail } from "./owner";

export type Viewer = { id: string; email: string; name: string; isOwner: boolean };

/**
 * The signed-in user, or null. Reads request headers, so call it behind <Suspense>. Memoized per
 * request: the header, the page and its metadata all ask, and each lookup is a database query.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const { id, email, name } = session.user;
  return { id, email, name, isOwner: isOwnerEmail(email) };
});

/** Admin pages: redirect to /login unless the owner is signed in. */
export async function requireOwner(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer?.isOwner) redirect("/login");
  return viewer;
}

/** Route handlers / server actions: throws instead of redirecting. */
export class Unauthorized extends Error {
  constructor() {
    super("Unauthorized");
  }
}
export async function assertOwner(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer?.isOwner) throw new Unauthorized();
  return viewer;
}
