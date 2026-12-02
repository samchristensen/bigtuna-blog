import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { pool } from "./index";

/** Any fixed number; only runMigrations takes this advisory lock. */
const MIGRATION_LOCK = 4_204_202;

/**
 * Applies pending SQL migrations from ./drizzle. Safe to run on every boot. Concurrent callers (instances
 * booting together, test files running in parallel) wait on a Postgres advisory lock: without it two of
 * them can both see a migration as pending on a fresh database and the second one fails.
 */
export async function runMigrations() {
  const client = await pool().connect();
  try {
    await client.query("select pg_advisory_lock($1)", [MIGRATION_LOCK]);
    await migrate(drizzle(client), { migrationsFolder: path.join(process.cwd(), "drizzle") });
  } finally {
    // If the unlock fails, destroy the connection instead of pooling it: ending the session frees the lock.
    const unlocked = await client.query("select pg_advisory_unlock($1)", [MIGRATION_LOCK]).then(
      () => true,
      () => false,
    );
    client.release(!unlocked);
  }
}
