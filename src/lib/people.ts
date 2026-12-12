import "server-only";
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db";
import { bannedEmails, comments, people, postInvites, user } from "@/db/schema";
import { isOwnerEmail } from "@/lib/owner";
import { assertOwner } from "@/lib/session";

/**
 * People: the addresses the owner added in /admin/people. Anyone may sign in (Google or GitHub) and
 * comment unless banned; being on the list also lets someone sign in with an emailed link. It does
 * not widen the read rule: private posts still need a per-post invite.
 */

export class PersonError extends Error {}

const normalize = (email: string) => email.trim().toLowerCase();

export async function isPerson(email: string): Promise<boolean> {
  const rows = await getDb().select({ email: people.email }).from(people).where(eq(people.email, normalize(email))).limit(1);
  return rows.length > 0;
}

export async function isBanned(email: string): Promise<boolean> {
  const rows = await getDb().select({ email: bannedEmails.email }).from(bannedEmails).where(eq(bannedEmails.email, normalize(email))).limit(1);
  return rows.length > 0;
}

/**
 * Who may get an emailed sign-in link: the owner, people on the list, and anyone invited to a private
 * post, unless banned. Everyone else signs in with Google or GitHub (see sign-in-links.ts).
 */
export async function maySignIn(email: string): Promise<boolean> {
  const e = normalize(email);
  if (isOwnerEmail(e)) return true;
  const [listed, invited, banned] = await Promise.all([
    isPerson(e),
    getDb().select({ email: postInvites.email }).from(postInvites).where(eq(postInvites.email, e)).limit(1),
    isBanned(e),
  ]);
  return (listed || invited.length > 0) && !banned;
}

/* ---------------------------------- owner --------------------------------- */
// Everything below checks the owner itself (assertOwner throws Unauthorized), so a caller that forgets cannot expose it.

export type PersonRow = { email: string; name: string; createdAt: Date; comments: number };

/** Everyone on the list, newest first, with how many (visible) comments they have written. */
export async function listPeople(): Promise<PersonRow[]> {
  await assertOwner();
  await connection();
  return getDb()
    .select({ email: people.email, name: people.name, createdAt: people.createdAt, comments: count(comments.id) })
    .from(people)
    .leftJoin(user, eq(sql`lower(${user.email})`, people.email))
    .leftJoin(comments, and(eq(comments.userId, user.id), isNull(comments.deletedAt)))
    .groupBy(people.email)
    .orderBy(desc(people.createdAt));
}

/** Adds someone, or renames them when they are already on the list. Banned addresses must be unbanned first. */
export async function addPerson(email: string, name: string): Promise<void> {
  await assertOwner();
  const e = normalize(email);
  if (isOwnerEmail(e)) throw new PersonError("That's your own address; you can always comment.");
  if (await isBanned(e)) throw new PersonError("That address is banned. Unban it on the Comments page first.");
  await getDb().insert(people).values({ email: e, name }).onConflictDoUpdate({ target: people.email, set: { name } });
}

/** Takes someone off the list: they can no longer sign in by email, only with Google or GitHub. Their comments stay. */
export async function removePerson(email: string): Promise<void> {
  await assertOwner();
  await getDb().delete(people).where(eq(people.email, normalize(email)));
}
