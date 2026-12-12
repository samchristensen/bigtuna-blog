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

/** The account a person is: the one attached by hand, else the one signed up with the same email. */
const accountOfPerson = sql`coalesce(${people.userId}, (select u.id from "user" u where lower(u.email) = ${people.email} limit 1))`;

export type PersonRow = {
  email: string;
  name: string;
  createdAt: Date;
  comments: number;
  /** The account, once they have one: its name and email as they signed up. */
  account: { id: string; name: string; email: string; attached: boolean } | null;
};

/** Everyone on the list, newest first, with their account (if any) and how many (visible) comments they have written. */
export async function listPeople(): Promise<PersonRow[]> {
  await assertOwner();
  await connection();
  const rows = await getDb()
    .select({
      email: people.email,
      name: people.name,
      createdAt: people.createdAt,
      attachedId: people.userId,
      accountId: user.id,
      accountName: user.name,
      accountEmail: user.email,
      comments: count(comments.id),
    })
    .from(people)
    .leftJoin(user, sql`${user.id} = ${accountOfPerson}`)
    .leftJoin(comments, and(eq(comments.userId, user.id), isNull(comments.deletedAt)))
    .groupBy(people.email, user.id)
    .orderBy(desc(people.createdAt));
  return rows.map((r) => ({
    email: r.email,
    name: r.name,
    createdAt: r.createdAt,
    comments: r.comments,
    account: r.accountId ? { id: r.accountId, name: r.accountName ?? "", email: r.accountEmail ?? "", attached: r.attachedId === r.accountId } : null,
  }));
}

export type UnattachedUser = { id: string; name: string; email: string; createdAt: Date; comments: number };

/** Accounts that are no one on the list yet (no person has their email or is attached to them), newest first. The owner's own is left out. */
export async function listUnattachedUsers(): Promise<UnattachedUser[]> {
  await assertOwner();
  await connection();
  const rows = await getDb()
    .select({ id: user.id, name: user.name, email: user.email, createdAt: user.createdAt, comments: count(comments.id) })
    .from(user)
    .leftJoin(comments, and(eq(comments.userId, user.id), isNull(comments.deletedAt)))
    .where(sql`not exists (select 1 from ${people} where ${people.userId} = ${user.id} or ${people.email} = lower(${user.email}))`)
    .groupBy(user.id)
    .orderBy(desc(user.createdAt));
  return rows.filter((u) => !isOwnerEmail(u.email));
}

/** Says this account is that person, for someone who signed up under another address. One account per person and the other way round. */
export async function attachPersonToUser(email: string, userId: string): Promise<void> {
  await assertOwner();
  const e = normalize(email);
  const db = getDb();
  const [account] = await db.select({ id: user.id, email: user.email }).from(user).where(eq(user.id, userId)).limit(1);
  if (!account) throw new PersonError("That account no longer exists.");
  if (isOwnerEmail(account.email)) throw new PersonError("That's your own account.");
  const [mine] = await db.select({ email: people.email }).from(people).where(eq(people.email, e)).limit(1);
  if (!mine) throw new PersonError("That person is no longer on the list.");
  const [other] = await db
    .select({ email: people.email })
    .from(people)
    .where(and(sql`${people.email} <> ${e}`, sql`(${people.userId} = ${userId} or ${people.email} = ${normalize(account.email)})`))
    .limit(1);
  if (other) throw new PersonError(`That account is already ${other.email}.`);
  await db.update(people).set({ userId }).where(eq(people.email, e));
}

/** Takes the hand-made link off; the person still matches an account with the same email. */
export async function detachPersonFromUser(email: string): Promise<void> {
  await assertOwner();
  await getDb().update(people).set({ userId: null }).where(eq(people.email, normalize(email)));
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
