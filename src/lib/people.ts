import "server-only";
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db";
import { bannedEmails, comments, people, postInvites, user } from "@/db/schema";

/**
 * People: the addresses the owner added in /admin/people. Being on the list is what lets a reader
 * comment. It does not widen the read rule: private posts still need a per-post invite.
 */

export class PersonError extends Error {}

const normalize = (email: string) => email.trim().toLowerCase();
const isOwnerEmail = (email: string) => email === process.env.OWNER_EMAIL?.trim().toLowerCase();

export async function isPerson(email: string): Promise<boolean> {
  const rows = await getDb().select({ email: people.email }).from(people).where(eq(people.email, normalize(email))).limit(1);
  return rows.length > 0;
}

export async function isBanned(email: string): Promise<boolean> {
  const rows = await getDb().select({ email: bannedEmails.email }).from(bannedEmails).where(eq(bannedEmails.email, normalize(email))).limit(1);
  return rows.length > 0;
}

/**
 * Who gets a sign-in link: the owner, people on the list, and anyone invited to a private post, unless
 * banned. Everyone else's request succeeds silently with no email (see mayRequestSignInLink).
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
// Callers MUST have verified the owner before using anything below.

export type PersonRow = { email: string; name: string; createdAt: Date; comments: number };

/** Everyone on the list, newest first, with how many (visible) comments they have written. */
export async function listPeople(): Promise<PersonRow[]> {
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
  const e = normalize(email);
  if (isOwnerEmail(e)) throw new PersonError("That's your own address; you can always comment.");
  if (await isBanned(e)) throw new PersonError("That address is banned. Unban it on the Comments page first.");
  await getDb().insert(people).values({ email: e, name }).onConflictDoUpdate({ target: people.email, set: { name } });
}

/** Takes someone off the list: they can no longer comment. Their existing comments stay. */
export async function removePerson(email: string): Promise<void> {
  await getDb().delete(people).where(eq(people.email, normalize(email)));
}
