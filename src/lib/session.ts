import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "./auth";

export type Viewer = { id: string; email: string; name: string; isOwner: boolean };

/** The signed-in user, or null. Reads request headers, so call it behind <Suspense>. */
export async function getViewer(): Promise<Viewer | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const { id, email, name } = session.user;
  const owner = process.env.OWNER_EMAIL?.trim().toLowerCase();
  return { id, email, name, isOwner: !!owner && email.toLowerCase() === owner };
}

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
