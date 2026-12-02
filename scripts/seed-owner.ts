/**
 * Creates (or updates the password of) the owner account.
 *   OWNER_EMAIL, OWNER_PASSWORD, DATABASE_URL, BETTER_AUTH_SECRET must be set.
 *   Local:  pnpm db:seed:owner
 *   Prod:   DATABASE_URL=<public url> OWNER_PASSWORD=... BETTER_AUTH_SECRET=... tsx scripts/seed-owner.ts
 */
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { eq } from "drizzle-orm";
import { getDb } from "../src/db";
import { runMigrations } from "../src/db/migrate";
import * as schema from "../src/db/schema";

function required(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is required`);
  return v;
}

async function main() {
  const email = required("OWNER_EMAIL").trim().toLowerCase();
  const password = required("OWNER_PASSWORD");
  await runMigrations();
  const db = getDb();

  // A throwaway instance with sign-up enabled; the app itself has sign-up disabled.
  const seeder = betterAuth({
    database: drizzleAdapter(db, { provider: "pg", schema }),
    emailAndPassword: { enabled: true, minPasswordLength: 12 },
  });

  const existing = await db.query.user.findFirst({ where: eq(schema.user.email, email) });
  if (existing) {
    const ctx = await seeder.$context;
    const hash = await ctx.password.hash(password);
    await db.update(schema.account).set({ password: hash }).where(eq(schema.account.userId, existing.id));
    console.log(`Updated password for ${email}`);
  } else {
    await seeder.api.signUpEmail({ body: { email, password, name: "Sam" } });
    console.log(`Created owner ${email}`);
  }
}

main().then(() => process.exit(0), (e) => {
  console.error(e);
  process.exit(1);
});
