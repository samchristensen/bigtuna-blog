import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/db";
import { commentGroups, comments, peopleGroupMembers, peopleGroups } from "@/db/schema";
import { assertOwner } from "@/lib/session";

/**
 * Groups: named sets of email addresses ("Family") the owner makes in /admin/people. Their one use is
 * hiding a comment from the public while letting a group see it (setCommentVisibility). Membership is
 * by email, like People and invites, so someone can be in a group before they have ever signed in.
 * Being in a group never widens the read rule for posts.
 */

export class GroupError extends Error {}

const normalize = (email: string) => email.trim().toLowerCase();

export type GroupRow = { id: string; name: string; members: string[] };

/* ---------------------------------- owner --------------------------------- */
// Everything below checks the owner itself (assertOwner throws Unauthorized), so a caller that forgets
// cannot expose or change groups and who sees a hidden comment.

/** Every group with its members (sorted), by name. */
export async function listGroups(): Promise<GroupRow[]> {
  await assertOwner();
  await connection();
  const db = getDb();
  const [groups, members] = await Promise.all([
    db.select().from(peopleGroups).orderBy(asc(peopleGroups.name)),
    db.select().from(peopleGroupMembers).orderBy(asc(peopleGroupMembers.email)),
  ]);
  return groups.map((g) => ({ id: g.id, name: g.name, members: members.filter((m) => m.groupId === g.id).map((m) => m.email) }));
}

export async function createGroup(name: string): Promise<void> {
  await assertOwner();
  const n = name.replace(/\s+/g, " ").trim();
  if (!n || n.length > 40) throw new GroupError("Give the group a name (up to 40 characters).");
  const inserted = await getDb().insert(peopleGroups).values({ name: n }).onConflictDoNothing().returning({ id: peopleGroups.id });
  if (inserted.length === 0) throw new GroupError("There is already a group with that name.");
}

/** Deletes a group. Comments that were shared with it stay hidden from everyone else. */
export async function deleteGroup(id: string): Promise<void> {
  await assertOwner();
  await getDb().delete(peopleGroups).where(eq(peopleGroups.id, id));
}

export async function addGroupMember(groupId: string, email: string): Promise<void> {
  await assertOwner();
  const [group] = await getDb().select({ id: peopleGroups.id }).from(peopleGroups).where(eq(peopleGroups.id, groupId)).limit(1);
  if (!group) throw new GroupError("That group no longer exists.");
  await getDb().insert(peopleGroupMembers).values({ groupId, email: normalize(email) }).onConflictDoNothing();
}

export async function removeGroupMember(groupId: string, email: string): Promise<void> {
  await assertOwner();
  await getDb()
    .delete(peopleGroupMembers)
    .where(and(eq(peopleGroupMembers.groupId, groupId), eq(peopleGroupMembers.email, normalize(email))));
}

/**
 * Sets who sees a comment. `restricted: false` shows it to everyone. Restricted: the owner and the
 * author always see it, plus the members of `groupIds` (none: only those two). Returns whether the
 * comment exists.
 */
export async function setCommentVisibility(commentId: string, input: { restricted: boolean; groupIds: string[] }): Promise<boolean> {
  await assertOwner();
  return getDb().transaction(async (tx) => {
    const found = await tx.update(comments).set({ restricted: input.restricted }).where(eq(comments.id, commentId)).returning({ id: comments.id });
    if (found.length === 0) return false;
    await tx.delete(commentGroups).where(eq(commentGroups.commentId, commentId));
    if (input.restricted && input.groupIds.length > 0) {
      const real = await tx.select({ id: peopleGroups.id }).from(peopleGroups).where(inArray(peopleGroups.id, input.groupIds));
      if (real.length > 0) await tx.insert(commentGroups).values(real.map((g) => ({ commentId, groupId: g.id })));
    }
    return true;
  });
}
