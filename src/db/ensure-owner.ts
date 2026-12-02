import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "./index";
import { account, user } from "./schema";

/**
 * Creates the owner account on first boot from OWNER_EMAIL + OWNER_PASSWORD_HASH (a Better Auth
 * password hash, never the plain password). Does nothing if the account exists or the variables are
 * unset, and never changes an existing account.
 */
export async function ensureOwner() {
  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  const hash = process.env.OWNER_PASSWORD_HASH;
  if (!email || !hash) return;

  const db = getDb();
  const existing = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1);
  if (existing.length > 0) return;

  const id = randomUUID();
  await db.transaction(async (tx) => {
    await tx.insert(user).values({ id, name: "Sam", email, emailVerified: true });
    await tx.insert(account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: hash });
  });
  console.log(`Created owner account for ${email}`);
}
